const get = id => document.getElementById(id);
const patients = [];
const natural = new Intl.Collator('zh-CN', {numeric:true});
const status = message => { get('status').textContent = message; };
function node(tag, caption, parent) {
  const element = document.createElement(tag);
  element.textContent = caption;
  parent.append(element);
  return element;
}
function button(parent, caption, action) {
  const element = node('button', caption, parent);
  element.onclick = action;
}
async function classify(entry) {
  if (/处方|药单|prescription/i.test(entry.file.name)) return true;
  const img = new Image();
  img.src = entry.url;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  ctx.drawImage(img,0,0,96,96);
  const pixels = ctx.getImageData(0,0,96,96).data;
  let pale = 0, ink = 0;
  for (let y=8;y<88;y++) for(let x=8;x<88;x++){
    const p=(y*96+x)*4, r=pixels[p], g=pixels[p+1], b=pixels[p+2];
    const spread=Math.max(r,g,b)-Math.min(r,g,b);
    if(Math.min(r,g,b)>155 && spread<48) pale++;
    if(Math.max(r,g,b)<130 && spread<40 && pixels[p-8]-r>40) ink++;
  }
  return pale>3400 && ink>65;
}
function render(open) {
  get('records').replaceChildren();
  patients.forEach((patient,index) => {
    const card = node('details','',get('records'));
    card.open = patient === open;
    const title = node('summary', '', card);
    const refresh = () => { title.textContent = `${index+1}. ${patient.name} · ${patient.images.length} 张`; };
    refresh();
    for (const [label,key] of [['姓名','name'],['诊断','diagnosis'],['中药','formula'],['西药','western']]) {
      const field = node('input','',node('label',label,card));
      field.value = patient[key];
      field.oninput = () => { patient[key] = field.value; refresh(); };
    }
    for (const [label,step] of [['上移',-1],['下移',1]]) button(card,label,() => {
      const target=index+step;
      if(target<0 || target>=patients.length) return;
      [patients[index],patients[target]]=[patients[target],patients[index]];
      render(patient);
    });
    const photos=node('div','',card);photos.className='photos';
    for(const [caption,rx] of [['患者照',false],['处方照',true]]) {
      for(const useCamera of [true,false]){
        const picker=node('input','',card);
        picker.type='file';
        picker.accept='image/*';
        picker.hidden=true;
        if(useCamera)picker.setAttribute('capture','environment');
        else picker.multiple=true;
        button(card,useCamera?'拍'+caption:'从相册选'+caption,()=>picker.click());
        picker.onchange=()=>{
          const selected=[...picker.files];
          if(!selected.length)return;
          for(const file of selected){
            const entry={file,url:URL.createObjectURL(file),rx,angle:0,trim:0};
            patient.images.push(entry);
          }
          render(patient);
        };
      }
    }
    for(const entry of patient.images) {
      const figure=node('figure','',photos);
      const preview=node('img','',figure);
      preview.src=entry.url;preview.alt=entry.file.name;preview.loading='lazy';
      Object.assign(preview.style,{display:'block',width:'auto',height:'auto',maxWidth:'100%',maxHeight:'125px',margin:'0 auto'});
      const rotate=()=>{preview.style.transform=`rotate(${entry.angle}deg) scale(${entry.angle%180?0.72:1})`;};
      rotate();
      node('small',entry.file.name,figure);
      if(entry.suggested) node('small','自动标为疑似处方，请核对',figure);
      const type=node('select','',node('label','类型',figure));
      for(const value of ['患者照片','处方']) node('option',value,type);
      type.selectedIndex=Number(entry.rx);
      type.onchange=()=>{entry.rx=type.selectedIndex===1;entry.suggested=false;render(patient);};
      button(figure,'旋转 90°',()=>{entry.angle=(entry.angle+90)%360;rotate();});
      if(!entry.rx)continue;
      const edges=entry.crop ??= {top:0,right:0,bottom:0,left:0};
      const cropStyle=()=>`inset(${edges.top}% ${edges.right}% ${edges.bottom}% ${edges.left}%)`;
      const updateCrop=()=>{preview.style.clipPath=cropStyle();};
      const openPreview=()=>{
        const dialog=node('dialog','',document.body);
        dialog.className='prescription-preview';
        const heading=node('h2','处方预览与裁剪',dialog);
        heading.id='prescription-preview-title';
        dialog.setAttribute('aria-labelledby',heading.id);
        const large=node('img','',dialog);
        large.src=entry.url;
        large.alt='处方照片';
        large.style.transform=preview.style.transform;
        large.style.clipPath=cropStyle();
        for(const [caption,side,opposite] of [['上','top','bottom'],['下','bottom','top'],['左','left','right'],['右','right','left']]){
          const field=node('input','',node('label',caption+'裁剪 %',dialog));
          field.type='number';field.min=0;field.max=90;field.value=edges[side];
          field.oninput=()=>{
            edges[side]=Math.max(0,Math.min(90-edges[opposite],Number(field.value)||0));
            large.style.clipPath=cropStyle();
            updateCrop();
          };
          field.onchange=()=>{field.value=edges[side];};
        }
        button(dialog,'完成',()=>dialog.close());
        dialog.addEventListener('close',()=>dialog.remove());
        dialog.showModal();
      };
      preview.style.cursor='zoom-in';
      preview.onclick=openPreview;
      button(figure,'预览并裁剪',openPreview);
      updateCrop();
    }
  });
}
async function importGroups(groups, rootName) {
  get('folder').disabled=true;
  get('export').disabled=true;
  status('正在读取图片并初分处方…');
  const retained=patients.filter(patient=>patient.consultation);
  for(const patient of patients.filter(patient=>!patient.consultation)){
    for(const entry of patient.images)URL.revokeObjectURL(entry.url);
  }
  patients.splice(0,patients.length,...retained);
  if(rootName) get('filename').value=rootName;
  for(const key of [...groups.keys()].sort(natural.compare)){
    const [name='',diagnosis='',...formula]=key.replace(/^\d+[.、_ -]+\s*/,'').trim().split(/\s+/);
    const images=groups.get(key).filter(file=>/\.(jpe?g|png|webp|bmp)$/i.test(file.name))
      .map(file=>({file,url:URL.createObjectURL(file),rx:false,angle:0,trim:0}));
    const patient={name,diagnosis,formula:formula.join(' '),western:'',images};
    patient.images.sort((a,b)=>natural.compare(a.file.name,b.file.name));
    for(const entry of patient.images){
      entry.rx=await classify(entry).catch(()=>false);
      entry.suggested=entry.rx;
    }
    const matches=retained.filter(p=>p.name===name && p.diagnosis===diagnosis);
    if(matches.length===1){
      const target=matches[0];
      target.images.push(...patient.images);
      if(!target.formula)target.formula=patient.formula;
    }else patients.push(patient);
  }
  render(patients[0]);
  get('folder').disabled=false;
  get('export').disabled=!patients.length;
  const empty=patients.filter(p=>!p.images.length).length;
  status(patients.length?`已导入 ${patients.length} 位患者，其中 ${empty} 位暂无可导入图片。`:'目录中未找到患者子文件夹。');
}
get('folder').onchange=async event=>{
  const groups=new Map();
  const files=[...event.target.files];
  for(const file of files){
    const [,folder,...relative]=file.webkitRelativePath.split('/');
    if(!folder || !relative.length)continue;
    if(!groups.has(folder))groups.set(folder,[]);
    groups.get(folder).push(file);
  }
  await importGroups(groups,files[0]?.webkitRelativePath.split('/')[0]);
};
if(typeof window.showDirectoryPicker==='function'){
  button(get('folder').closest('section'),'导入完整文件夹（含空目录）',async()=>{
    try{
      const root=await window.showDirectoryPicker({mode:'read'});
      const groups=new Map();
      for await(const patient of root.values()){
        if(patient.kind!=='directory')continue;
        const files=[];
        for await(const entry of patient.values()){
          if(entry.kind==='file' && /\.(jpe?g|png|webp|bmp)$/i.test(entry.name)) files.push(await entry.getFile());
        }
        groups.set(patient.name,files);
      }
      await importGroups(groups,root.name);
    }catch(error){
      if(error.name!=='AbortError')status('无法读取完整目录。可使用普通导入，并用「新增患者」补录空文件夹。');
    }
  });
}
const photoStep=document.querySelector('main');
photoStep.hidden=true;
button(get('folder').closest('section'),'返回问诊',()=>{
  photoStep.hidden=true;
  get('visit').hidden=false;
  window.scrollTo(0,0);
});
window.addEventListener('message',event=>{
  if(event.source!==get('consultation').contentWindow || event.data?.type!=='clinic-consultation-ready')return;
  const record=event.data.record;
  if(!record?.caseCode || !record.patient?.name)return;
  let patient=patients.find(p=>p.consultation?.caseCode===record.caseCode);
  if(!patient){
    patient={formula:'',western:'',images:[]};
    patients.push(patient);
  }
  Object.assign(patient,{name:record.patient.name,diagnosis:record.patient.diagnosis,consultation:record});
  get('visit').hidden=true;
  photoStep.hidden=false;
  get('export').disabled=false;
  render(patient);
  status('问诊已加入文档。现在可以拍照、选图或直接导出。');
  window.scrollTo(0,0);
});
