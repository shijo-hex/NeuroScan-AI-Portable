const {chromium}=require('../frontend/node_modules/playwright')
const {inflateSync}=require('node:zlib')
const {execFileSync}=require('node:child_process')
const fs=require('node:fs'),assert=require('node:assert/strict')
const api=(process.env.VITE_API_BASE_URL||'http://127.0.0.1:8000')+'/api/v1/'
const ui=process.env.UI_URL||'http://localhost:5173'
const dir=(process.env.MRI_OUTPUT_DIR||'results')+'/'
const samples=[0,1,2].map(i=>dir+'synthetic/demo'+i+'.dcm')
const pct=v=>v>=.99995?'>99.99%':v>0&&v<.00005?'<0.01%':(v*100).toFixed(2)+'%'
const clean=s=>assert(!/SECRET123|SENTINEL|19980101|HIDDEN_TAG|2\.25\.55555|demo\d\.dcm/.test(s))
async function run(){
 const browser=await chromium.launch({channel:'msedge'})
 try{
 const p=await browser.newPage({viewport:{width:1320,height:860}})
 const issues=[],remote=[]
 p.on('pageerror',e=>issues.push(e.name))
 p.on('request',r=>{const u=new URL(r.url());if(u.protocol.startsWith('http')&&!['127.0.0.1','localhost'].includes(u.hostname))remote.push(u.hostname)})
 const ready=await (await fetch(api+'ready')).json()
 assert(['cpu','cuda'].includes(ready.device))
 await p.goto(ui+'/analysis')
 await p.getByText('Connected').waitFor()
 const click=name=>p.getByRole('button',{name,exact:true}).click()
 await click('DICOM series')
 await p.locator('.dc input[type=checkbox]').check()
 const upload=async(files,status=200)=>{
 const pending=p.waitForResponse(r=>r.url().endsWith('/dicom/inspect')&&r.request().method()==='POST')
 await p.getByLabel('DICOM instances').setInputFiles(files)
 const r=await pending
 assert.equal(r.status(),status)
 const body=await r.json()
 clean(JSON.stringify(body))
 return body
 }
 await upload({name:'SECRET123.dcm',mimeType:'application/dicom',buffer:Buffer.from('bad')},400)
 await p.getByRole('alert').waitFor()
 const single=await upload([samples[2]])
 await p.getByText('Slice 1 of 1').waitFor()
 await click('Clear series')
 await p.locator('.dc input[type=checkbox]').check()
 const multi=await upload(samples)
 assert.deepEqual(multi.slices.map(s=>s.offset_mm),[0,4,8])
 const png=single.slices[0].preview_png
 assert.equal(multi.slices[1].preview_png,png)
 await click('Next slice')
 await p.getByText('Slice 2 of 3').waitFor()
 assert.equal(await p.locator('.dc-image img').getAttribute('src'),'data:image/png;base64,'+png)
 for(const width of [1320,390]){
 await p.setViewportSize({width,height:860})
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await p.screenshot({path:dir+'inspection-'+width+'.png',fullPage:true,animations:'disabled'})
 await click('Toggle theme')
 }
 await p.setViewportSize({width:1320,height:900})
 const pending=p.waitForResponse(r=>r.url().includes('/dicom/analyze?')&&r.request().method()==='POST')
 await click('Analyze slice 2')
 const selected=await (await pending).json()
 clean(JSON.stringify(selected))
 assert.equal(selected.slice_number,2)
 const a=selected.result
 assert(a?.explanations.available,a?.explanations.status||selected.code)
 await p.getByText('Converted DICOM slice 2 of 3').waitFor()
 const data=new FormData()
 data.append('file',new Blob([Buffer.from(png,'base64')],{type:'image/png'}),'slice.png')
 const b=await (await fetch(api+'analyze',{method:'POST',body:data})).json()
 for(const key of ['prediction','individual_models','ensemble'])assert.deepEqual(a[key],b[key])
 assert.equal(a.explanations.target_class,a.prediction.class_name)
 for(const [name,key] of [['ResNet-50','resnet50_overlay'],['EfficientNet-B7','efficientnet_b7_overlay']]){
 const img=p.getByAltText(name+' Grad-CAM',{exact:true})
 await img.waitFor()
 assert((await img.getAttribute('src'))==='data:image/png;base64,'+a.explanations[key])
 assert(a.explanations[key]===b.explanations[key])
 assert.deepEqual(await img.evaluate(async el=>{await el.decode();return [el.naturalWidth,el.naturalHeight]}),[224,192])
 }
 const body=await p.locator('body').innerText()
 clean(body)
 const download=p.waitForEvent('download')
 await click('Download PDF')
 const file=await (await download).path()
 const pdf=fs.readFileSync(file),start=pdf.indexOf('stream\n')+7
 const stream=inflateSync(pdf.subarray(start,pdf.indexOf('endstream',start))).toString('latin1')
 clean(stream)
 assert(stream.includes('DICOM slice 2 of 3'))
 assert.equal((stream.match(/\/I\d+ Do/g)||[]).length,3)
 for(const model of [a.prediction,...Object.values(a.individual_models)]){
 assert(body.includes(pct(model.confidence)))
 assert(stream.includes(pct(model.confidence)))
 }
 assert(/Pages:\s+1/.test(execFileSync('pdfinfo',[file]).toString()))
 await p.screenshot({path:dir+'synthetic-result.png',fullPage:true,animations:'disabled'})
 await p.goto(ui+'/history')
 await p.getByText('No analyses yet').waitFor()
 assert.deepEqual(await p.evaluate(()=>[Object.keys(localStorage).filter(k=>k!=='theme'),Object.keys(sessionStorage)]),[[],[]])
 assert.deepEqual(remote,[]);assert.deepEqual(issues,[])
 const evidence={ready,synthetic:true,invalidUpload:400,singleMatchesSelected:true,offsets:[0,4,8],ordinal:2,sha256:selected.png_sha256,modelAndEnsembleProbabilitiesEqualToPNG:true,bothMapsByteIdenticalToPNG:true,camDimensions:[224,192],pdfImages:3,pdfAndUiTopProbabilitiesMatch:true,historyClearedByReload:true,remote,issues,processing_ms:a.processing_time_ms}
 fs.writeFileSync(dir+'live.json',JSON.stringify(evidence,null,2));console.log(evidence)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})

