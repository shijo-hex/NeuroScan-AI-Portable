const {chromium}=require('../frontend/node_modules/playwright')
const assert=require('node:assert/strict'),fs=require('node:fs'),z=require('node:zlib')
const {execFileSync}=require('node:child_process')
const ui=process.env.UI_URL||'http://localhost:5173'
const dir=(process.env.MRI_OUTPUT_DIR||'results')+'/stage11'
const example=process.env.SEG_VALIDATION_PNG
fs.mkdirSync(dir,{recursive:true})
async function run(){
 const browser=await chromium.launch({channel:'msedge'})
 const evidence={}
 try{
 const p=await browser.newPage({viewport:{width:1280,height:860}})
 const issues=[]
 p.on('pageerror',e=>issues.push(e.name))
 p.on('request',r=>{const u=new URL(r.url());if(u.protocol.startsWith('http')&&!['localhost','127.0.0.1'].includes(u.hostname)) issues.push('remote')})
 const click=name=>p.getByRole('button',{name,exact:true}).click()
 await p.goto(ui+'/analysis')
 await p.getByText('Connected').waitFor()
 for(const dicom of [false,true]){
 const result=p.waitForResponse(r=>r.url().includes('/segment?')&&r.request().method()==='POST',{timeout:70000})
 if(!dicom){
   await p.getByLabel('Upload MRI file').setInputFiles(example||dir+'/pattern.png')
   await click('Analyze MRI')
   await p.locator('.seg input[type=checkbox]').check()
   await click('Run segmentation')
 }else{
   await click('Reset analysis')
   await click('DICOM series')
   await p.locator('.dc input[type=checkbox]').check()
   await p.getByLabel('DICOM instances').setInputFiles(dir+'/fixture.dcm')
   await p.getByLabel(/Include U-Net/).check()
   await click('Analyze slice 1')
 }
 const resp=await result
 assert.equal(resp.status(),200)
 const r=await resp.json()
 assert(!JSON.stringify(r).includes('SECRET123'))
 const panel=p.locator('.seg')
 const span=panel.getByTestId('seg-mask')
 await span.waitFor()
 assert(await span.evaluate((el,b64)=>getComputedStyle(el).maskImage.includes(b64),r.mask_png))
 const text=await panel.innerText()
 assert(text.includes(r.foreground_pixels.toLocaleString('en-US')))
 if(dicom){
   assert.equal(r.area_mm2,r.foreground_pixels)
   assert(text.includes(r.area_mm2.toFixed(2)))
 }else{
   assert.equal(r.area_mm2,null)
   assert(text.includes('Physical area unavailable'))
   fs.writeFileSync(dir+'/live-mask.png',Buffer.from(r.mask_png,'base64'))
 }
 const slider=panel.getByRole('slider')
 await slider.press('End')
 assert.equal(await span.evaluate(el=>getComputedStyle(el).opacity),'1')
 await slider.press('Home')
 assert.equal(await span.evaluate(el=>getComputedStyle(el).opacity),'0')
 await slider.fill('55')
 if(!dicom)await panel.screenshot({path:dir+'/ui.png'})
 await p.setViewportSize({width:390,height:844})
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await p.setViewportSize({width:1280,height:860})
 const download=p.waitForEvent('download')
 await click('Download PDF')
 const file=await (await download).path()
 assert(/Pages:\s+2/.test(execFileSync('pdfinfo',[file]).toString()))
 const pdf=fs.readFileSync(file)
 let found=false
 for(let pos=0;(pos=pdf.indexOf('stream\n',pos))>=0;){
   pos+=7
   let stream=''
   try{stream=z.inflateSync(pdf.subarray(pos,pdf.indexOf('endstream',pos))).toString('latin1')}catch{continue}
   if(!stream.includes('(U-Net segmentation) Tj'))continue
   assert(stream.includes(r.model_version))
   assert(stream.includes('Foreground pixels    '+r.foreground_pixels))
   assert(stream.includes(dicom?r.area_mm2.toFixed(2):'Physical area unavailable'))
   assert.equal((stream.match(/\/I\d+ Do/g)||[]).length,2)
   found=true
 }
 assert(found)
 const rendered=execFileSync('pdftoppm',['-q','-f','2','-singlefile','-scale-to','800','-png',file],{maxBuffer:4000000})
 assert(rendered.length>10000)
 if(!dicom)fs.writeFileSync(dir+'/report-page.png',rendered)
 evidence[dicom?'syntheticDicom':example?'validation':'syntheticRaster']={model:r.model_version,width:r.width,height:r.height,foreground:r.foreground_pixels,area:r.area_mm2,pdfPages:2,imagesOnSecondPage:2,slider:true,mobile:true}
 }
 assert.deepEqual(issues,[])
 fs.writeFileSync(dir+'/browser.json',JSON.stringify(evidence,null,2))
 console.log(evidence)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
