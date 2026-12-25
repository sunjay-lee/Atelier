"""Package small, deterministic GB2312 + Latin fallback fonts under the SIL OFL."""
from pathlib import Path
import os
from fontTools import subset
from fontTools.ttLib import TTFont
from concurrent.futures import ProcessPoolExecutor
root=Path(__file__).resolve().parents[1]
assets=root/'plugins/atelier/skills/atelier/assets'
assets.mkdir(exist_ok=True)
def subset_font(spec):
    family,weight=spec
    source=Path(os.environ.get('ATELIER_NOTO_DIR', '/usr/share/fonts/opentype/noto'))/f'Noto{family}CJK-{weight}.ttc'
    font=TTFont(source,fontNumber=2,recalcTimestamp=False)
    if not font['name'].getDebugName(1).startswith('Noto '+family+' CJK SC'):
        raise ValueError('Expected the Simplified Chinese face at index 2')
    print(source,font['name'].getDebugName(0),flush=True)
    codes=set(range(32,256))|set(range(0x2000,0x2070))|set(range(0x3000,0x3040))|set(range(0xff01,0xff60))
    for a in range(161,248):
        for b in range(161,255):
            try: codes.add(ord(bytes([a,b]).decode('gb2312')))
            except UnicodeDecodeError: pass
    codes.update(map(ord,'霁澄翎鸢氤氲祈翩霓離懸躍軌體東夢風設計藝術漢字誌寫創作冬時齊雲間聽聲飛鳥樣嘗試標題萬國門長與畫張海報讓處陽氣華臺藍實圖謝謝緣潮汐鐵極靜圖形編輯覺視記憶書場遙遠變聲裡見萬物時間'))
    opt=subset.Options()
    opt.name_IDs=['*']
    opt.hinting=False
    opt.layout_features=['kern','liga','clig','ccmp']
    sub=subset.Subsetter(options=opt)
    sub.populate(unicodes=codes)
    sub.subset(font)
    new='Atelier '+family
    ps='Atelier'+family+'-'+weight
    for rec in font['name'].names:
        val={1:new,2:weight,3:'0.3;'+ps,4:new+' '+weight,6:ps,16:new,17:weight}.get(rec.nameID)
        if val:rec.string=val.encode(rec.getEncoding())
    if 'CFF ' in font:
        c=font['CFF '].cff
        c.fontNames[0]=ps
        c.topDictIndex[0].FamilyName=new
        c.topDictIndex[0].FullName=new+' '+weight
    font.save(assets/(ps+'.otf'))
    if weight=='Regular' and family=='Sans':
        (assets/'coverage.txt').write_text(''.join(map(chr,sorted(font.getBestCmap().keys()))))
if __name__=='__main__':
    with ProcessPoolExecutor(3) as p:list(p.map(subset_font,[('Sans','Regular'),('Sans','Bold'),('Serif','Regular')]))
