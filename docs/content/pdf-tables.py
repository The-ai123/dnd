"""Reconstruct literal PDF table cells, including wrapped cells and column continuations."""
import importlib.util
from pathlib import Path
import re
from functools import lru_cache

spec=importlib.util.spec_from_file_location('c',Path(__file__).with_name('pdf-parity-common.py'));c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)


def clusters(values,count):
    """Optimal contiguous 1-D clusters; independent of source JSON/table contents."""
    xs=sorted(values);n=len(xs);assert count<=n
    def cost(i,j):
        mean=sum(xs[i:j])/(j-i)
        return sum((x-mean)**2 for x in xs[i:j])
    dp={(0,0):(0,[])}
    for k in range(1,count+1):
        for end in range(k,n+1):
            candidates=[(dp[k-1,start][0]+cost(start,end),dp[k-1,start][1]+[(start,end)]) for start in range(k-1,end) if (k-1,start) in dp]
            dp[k,end]=min(candidates,key=lambda v:v[0])
    return [xs[i] for i,j in dp[count,n][1]]


@lru_cache(None)
def word_parts(page):
    import pymupdf
    book=pymupdf.open(c.ROOT/'.cache/s01/SRD_CC_v5.2.1.pdf');source=book[page-1];words=[];spans=[]
    for block in source.get_text('rawdict',flags=pymupdf.TEXTFLAGS_TEXT)['blocks']:
        for line in block.get('lines',[]):
            for span in line['spans']:
                if 'GillSans' not in span['font'] or abs(span['size']-9.5)>.1:continue
                spans.append(dict(x=span['origin'][0],y=source.rect.height-span['origin'][1],right=span['bbox'][2]))
                pending=[]
                for char in [*span['chars'],dict(c=' ')]:
                    if char['c'].isspace():
                        if pending:
                            words.append([''.join(v['c'] for v in pending),span['font'],span['size'],pending[0]['origin'][0],source.rect.height-pending[0]['origin'][1],page]);pending=[]
                    else:pending.append(char)
    return words,spans


def cells(parts,boundaries=None,wide=None,allow_empty=False):
    headers=[f for f in parts if 'SemiBold' in f[1] and abs(f[2]-9.25)<.1];data=[f for f in parts if f not in headers]
    # Some printed header cells use 9.5pt instead of the usual 9.25pt.
    extra=[f for f in data if any(abs(f[4]-h[4])<1 for h in headers)]
    headers+=extra;data=[f for f in data if f not in extra]
    baselines=[]
    for f in headers:
        group=next((g for g in baselines if abs(g[0][4]-f[4])<1),None)
        if group is None:baselines.append([f])
        else:group.append(f)
    count=max(len(g) for g in baselines);starts=clusters([f[3] for f in headers],count)
    bounds=boundaries or [-1,*[x-6 for x in starts[1:]],613]
    assert len(bounds)==count+1
    words,spans=word_parts(parts[0][5]);column=parts[0][3]>=306
    if wide is None:wide=not column and any(s['right']>306 and any(abs(s['x']-f[3])<1 and abs(s['y']-f[4])<1 for f in data) for s in spans)
    top=max(f[4] for f in data)+1;bottom=min(f[4] for f in data)-1
    data=[f for f in words if bottom<=f[4]<=top and (wide or (f[3]>=306)==column)]
    def text(fs):return c.text([f[0] for f in sorted(fs,key=lambda f:(-round(f[4],1),f[3]))]).replace('\n',' ').replace('\u200b','').strip()
    names=[text([f for f in headers if bounds[i]<=f[3]<bounds[i+1]]) for i in range(count)]
    anchors=sorted([f for f in data if bounds[0]<=f[3]<bounds[1]],key=lambda f:-f[4]);rows=[];groups=[]
    for f in anchors:
        if groups and groups[-1][-1][4]-f[4]<13.7:groups[-1].append(f)
        else:groups.append([f])
    for i,group in enumerate(groups):
        top=group[0][4]+1;bottom=groups[i+1][0][4]+1 if i+1<len(groups) else 0
        rows.append([text([f for f in data if bounds[col]<=f[3]<bounds[col+1] and bottom<f[4]<=top]) for col in range(count)])
    if count%2==0 and names[:count//2]==names[count//2:]:
        mid=count//2;rows=[r[:mid] for r in rows if any(r[:mid])]+[r[mid:] for r in rows if any(r[mid:])];names=names[:mid]
    assert rows and (allow_empty or all(all(row) for row in rows)),(names,rows)
    return names,rows


def extract(stream):
    output=[];tables=[];i=0
    while i<len(stream):
        first=stream[i]
        if 'SemiBold' not in first[1] or abs(first[2]-10.5)>.2:
            output.append(first);i+=1;continue
        end=i+1;caption=[first[0]]
        while end<len(stream) and 'SemiBold' in stream[end][1] and abs(stream[end][2]-10.5)<.2:
            caption.append(stream[end][0]);end+=1
        begin=end
        while end<len(stream) and 'GillSans' in stream[end][1] and 9.2<=stream[end][2]<=9.6:end+=1
        assert end>begin,caption
        parts=stream[begin:end];segments=[]
        for f in parts:
            if not segments or (f[5],f[3]>=306)!=(segments[-1][0][5],segments[-1][0][3]>=306):segments.append([])
            segments[-1].append(f)
        names=None;rows=[]
        for segment in segments:
            header,values=cells(segment)
            assert names is None or names==header,(caption,names,header)
            names=header;rows.extend(values)
        title=' '.join(caption);text=title+'\n\n| '+' | '.join(names)+' |\n| '+' | '.join('---' for n in names)+' |\n'+'\n'.join('| '+' | '.join(row)+' |' for row in rows)
        output.append([text,'retained-printed-table',9.5,first[3],first[4],first[5]])
        tables.append(dict(caption=title,page=first[5],headers=names,rows=rows,fragments=parts));i=end
    return output,tables
