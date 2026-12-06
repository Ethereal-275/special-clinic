const encoder=new TextEncoder();
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);
function zip(files){
  const parts=[],central=[];
  let offset=0,size=0;
  const header=(length,signature)=>{const b=new Uint8Array(length);const d=new DataView(b.buffer);d.setUint32(0,signature,true);return [b,(p,v)=>d.setUint16(p,v,true),(p,v)=>d.setUint32(p,v,true)];};
  for(const [name,value] of files){
    const data=typeof value==='string'?encoder.encode(value):value;
    const path=encoder.encode(name);
    let crc=-1;
    for(const byte of data){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
    crc^=-1;
    const [l,ls,ll]=header(30,0x04034b50),[c,cs,cl]=header(46,0x02014b50);
    ls(4,20);ll(14,crc);ll(18,data.length);ll(22,data.length);ls(26,path.length);
    cs(4,20);cs(6,20);cl(16,crc);cl(20,data.length);cl(24,data.length);cs(28,path.length);cl(42,offset);
    parts.push(l,path,data);central.push(c,path);offset+=l.length+path.length+data.length;size+=c.length+path.length;
  }
  const [end,es,el]=header(22,0x06054b50);
  es(8,files.length);es(10,files.length);el(12,size);el(16,offset);
  return new Blob([...parts,...central,end],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}
const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const word='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const relationships=content=>`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${content}</Relationships>`;
const run=(value,{bold=false,red=false}={})=>`<w:r><w:rPr>${bold?'<w:b/>':''}${red?'<w:color w:val="C62828"/>':''}<w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t xml:space="preserve">${esc(value)}</w:t></w:r>`;
const paragraph=(value,bold=false)=>`<w:p>${run(value,{bold})}</w:p>`;
function historyParagraph(section){
  const template=document.createElement('template');
  template.innerHTML=section.html || '';
  const output=[run(section.label+'：')];
  const lineBreak='<w:r><w:br/></w:r>';
  function visit(item,red=false){
    if(item.nodeType===Node.TEXT_NODE){output.push(run(item.textContent,{red}));return;}
    if(item.nodeType!==Node.ELEMENT_NODE)return;
    if(item.tagName==='BR'){output.push(lineBreak);return;}
    const color=(item.style.color || item.getAttribute('color') || '').replace(/\s/g,'').toLowerCase();
    const highlight=color ? ['red','#c62828','rgb(198,40,40)','#ff0000','rgb(255,0,0)'].includes(color) : red;
    if(['DIV','P','LI'].includes(item.tagName) && item.previousSibling)output.push(lineBreak);
    for(const child of item.childNodes)visit(child,highlight);
  }
  for(const child of template.content.childNodes)visit(child);
  if(output.length===1)output.push(run(section.text || ''));
  return `<w:p>${output.join('')}</w:p>`;
}
async function photo(entry){
  const img=new Image();img.src=entry.url;await img.decode();
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,1800/Math.max(img.naturalWidth,img.naturalHeight));
  const w=Math.round(img.naturalWidth*scale),h=Math.round(img.naturalHeight*scale);
  const {top=0,right=0,bottom=0,left=0}=(entry.rx ? entry.crop : null) || {};
  const x=Math.floor(img.naturalWidth*left/100),y=Math.floor(img.naturalHeight*top/100);
  const sw=Math.max(1,Math.round(img.naturalWidth*(1-(left+right)/100)));
  const sh=Math.max(1,Math.round(img.naturalHeight*(1-(top+bottom)/100)));
  const cw=Math.max(1,Math.round(w*(1-(left+right)/100)));
  const ch=Math.max(1,Math.round(h*(1-(top+bottom)/100)));
  [canvas.width,canvas.height]=entry.angle%180?[ch,cw]:[cw,ch];
  const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(entry.angle*Math.PI/180);
  ctx.drawImage(img,x,y,sw,sh,-cw/2,-ch/2,cw,ch);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.9));
  if(!blob)throw Error('无法转换 '+entry.file.name);
  return {data:new Uint8Array(await blob.arrayBuffer()),ratio:canvas.height/canvas.width};
}
get('export').onclick=async()=>{
  get('export').disabled=true;
  try{
    status('正在生成 Word…');
    const body=[],media=[],rels=[];
    const drawing=async entry=>{
      const {data,ratio}=await photo(entry);
      const id=media.length+1,cx=(entry.rx?Math.min(12,23.5/ratio):5)*360000,cy=Math.round(cx*ratio);
      media.push([`word/media/${id}.jpg`,data]);
      rels.push(`<Relationship Id="rId${id}" Type="${office}/image" Target="media/${id}.jpg"/>`);
      return `<w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Photo ${id}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Photo"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    };
    for(const [index,p] of patients.entries()){
      body.push(paragraph(`${index+1}. ${p.name || '姓名待补充'}  ${p.diagnosis}`,true));
      if(p.consultation){
        const {patient,sections,extraNotes}=p.consultation;
        const details=[['就诊日期',patient.visitDate],['记录人',patient.recorder],['主诉',patient.chiefComplaint]];
        for(const [label,value] of details){
          if(!value?.trim())continue;
          const [first,...rest]=value.trim().split(/\r?\n/);
          body.push(paragraph(label+'：'+first),...rest.map(line=>paragraph(line)));
        }
        for(const section of sections)if(section.text?.trim())body.push(historyParagraph(section));
        if(extraNotes?.trim())body.push(paragraph('备注：'+extraNotes.trim()));
      }
      const clinical=p.images.filter(x=>!x.rx);
      for(let j=0;j<clinical.length;j+=2){
        const row=[];for(const entry of clinical.slice(j,j+2))row.push(await drawing(entry));
        body.push(`<w:p>${row.join('')}</w:p>`);
      }
      body.push(paragraph('用药：'+get('doctor').value),paragraph('中药：'+(p.formula || '待确认')));
      if(p.western.trim())body.push(paragraph('西药：'+p.western));
      for(const entry of p.images.filter(x=>x.rx))body.push(`<w:p>${await drawing(entry)}</w:p>`);
      body.push('<w:p/>');
    }
    const doc=`<w:document xmlns:w="${word}" xmlns:r="${office}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1800" w:bottom="1440" w:left="1800" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    const file=zip([
      ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
      ['_rels/.rels',relationships(`<Relationship Id="rId1" Type="${office}/officeDocument" Target="word/document.xml"/>`)],
      ['word/document.xml',doc],['word/_rels/document.xml.rels',relationships(rels.join(''))],...media
    ]);
    const url=URL.createObjectURL(file),link=node('a','',document.body);
    const dated=patients.filter(p=>p.consultation?.patient.visitDate);
    const title=dated.length
      ? dated.map(p=>[p.name,p.diagnosis,p.consultation.patient.visitDate].filter(Boolean).join('_')).join('、')
      : get('filename').value.trim()||'特需使用';
    link.href=url;link.download=title.replace(/\.docx$/i,'').replace(/[<>:"/\\|?*]/g,'_').slice(0,190)+'.docx';
    link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    status(`已生成 Word，共 ${patients.length} 位患者、${media.length} 张图片。`);
  }catch(error){status('导出失败。'+error.message);}finally{get('export').disabled=false;}
};
