// Run after npm run build: electron scripts/learning-smoke.cjs
// Uses only disposable local data; never connects to a real WebDAV account.
const { app } = require('electron');
const fs = require('node:fs'); const path = require('node:path'); const assert = require('node:assert/strict');
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cards-learning-ui-'));
const repo = path.resolve(__dirname, '../..');
app.setPath('userData', path.join(root, 'electron-data'));
app.commandLine.appendSwitch('disable-gpu');
const { emptyLibrary, NEW_REVIEW } = require(path.join(repo, 'desktop/dist/main/shared/types.js'));
const { defaultSettings } = require(path.join(repo, 'desktop/dist/main/shared/settings.js'));
fs.mkdirSync(app.getPath('userData'), {recursive:true});
fs.writeFileSync(path.join(app.getPath('userData'), 'library.json'), JSON.stringify({...emptyLibrary(), decks:[{id:'d',folderId:null,name:'学习闭环测试',position:0,spellEnabled:true}], cards:Array.from({length:12},(_,i)=>({id:String(i),deckId:'d',front:'cat',back:'猫',review:{...NEW_REVIEW},starred:false}))}));
fs.writeFileSync(path.join(app.getPath('userData'), 'settings.json'), JSON.stringify({...defaultSettings(),shuffle:false,autoPlayAudio:false}));
const wait = ms => new Promise(r=>setTimeout(r,ms));
let win;
app.on('browser-window-created', (_e,w)=>{ win=w; w.hide(); w.webContents.once('did-finish-load',()=>run().catch(async e=>{console.error(e);console.error(await w.webContents.executeJavaScript('document.body.innerText'));app.exit(1)})); });
async function evaluate(code) { return win.webContents.executeJavaScript(code); }
async function click(text) { await evaluate(`(()=>{const b=${JSON.stringify(text)}==='开始学习'?document.querySelector('.deck-page .page-actions > button'):[...document.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith(${JSON.stringify(text)}));if(!b)throw Error('Missing button '+${JSON.stringify(text)});if(b.disabled)throw Error('Disabled button');b.click()})()`); await wait(75); }
async function type(value) { await evaluate(`(()=>{const i=document.querySelector('input.spell-keyboard');if(!i)throw Error('Missing spelling input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`);await wait(30); }
async function run() {
  await wait(250);
  await click('学习闭环测试'); await click('开始学习');
  let recognitionFailed=false, spellingFailed=false, corrected=false, sections=0, edited=false;
  for(let step=0;step<180;step++) {
    const state=await evaluate(`({text:document.body.innerText,spell:!!document.querySelector('.spell-card'),correction:document.body.innerText.includes('正确拼写：'),summary:!!document.querySelector('h2')&&document.querySelector('h2').textContent.includes('完成')})`);
    if(state.summary) {
      sections++;
      if(state.text.includes('继续下一组')) {await click('继续下一组');continue;}
      break;
    }
    if(state.spell) {
      if(!spellingFailed) {
        await type('oops');await click('检查');spellingFailed=true;
        assert((await evaluate('document.body.innerText')).includes('正确拼写：cat'));
        const data=await evaluate('window.cards.getLibrary()');assert(data.cards.every(c=>!c.spellReview||c.spellReview.reps===0));
        await type('cat');await click('确认纠错');await click('稍后回测');corrected=true;continue;
      }
      await type('cat');await click('检查');await click('下一题（记得）');
    } else if(state.text.includes('显示答案')) {
      if(recognitionFailed && !edited) {
        await click('编辑');await click('保存');edited=true;
        assert((await evaluate('document.body.innerText')).includes('显示答案'));
      }
      await click('显示答案');
      if(!recognitionFailed) {await click('重来');recognitionFailed=true;} else await click('记得');
    } else throw Error('Unexpected screen '+state.text);
  }
  const lib=await evaluate('window.cards.getLibrary()');
  assert(recognitionFailed&&spellingFailed&&corrected);assert(sections>=2);
  assert.equal(lib.newCardsStudied,12);
  assert(lib.cards.every(c=>c.review.reps===1),'recognition repeated FSRS submissions');
  assert(lib.cards.every(c=>c.spellReview&&c.spellReview.reps===1),'spelling missing or repeated FSRS submissions');
  assert.equal(lib.cards.filter(c=>c.spellReview.relearning).length,1);
  
  await click('返回');
  const snapshot = JSON.stringify(await evaluate('window.cards.getLibrary()'));
  await click('练习'); await click('显示答案'); await click('记得');
  assert.equal(JSON.stringify(await evaluate('window.cards.getLibrary()')),snapshot,'free practice changed schedule');
  await click('返回');
  const nextLibrary = await evaluate('window.cards.getLibrary()');
  nextLibrary.cards.forEach(c=>{ c.spellReview.due=0; });
  await evaluate(`window.cards.setLibrary(${JSON.stringify(nextLibrary)})`);
  await win.webContents.reload(); await wait(300);
  await click('学习闭环测试'); await click('开始学习');
  const beforeAbort = await evaluate('window.cards.getLibrary()');
  await click('不会，看答案'); await click('返回'); await wait(100);
  const afterAbort = await evaluate('window.cards.getLibrary()');
  assert.equal(afterAbort.cards.reduce((s,c)=>s+c.spellReview.reps,0), beforeAbort.cards.reduce((s,c)=>s+c.spellReview.reps,0)+1,'aborted failure not committed exactly once');
  console.log(JSON.stringify({ok:true,sections,recognitionTracks:12,spellingTracks:12,newWords:lib.newCardsStudied,correctionRetest:true,editPreservedSession:edited,freePracticeIsolated:true,abortedFailureCommittedOnce:true}));
  app.exit(0);
}
require(path.join(repo,'desktop/dist/main/main/main.js'));
setTimeout(()=>{console.error('Smoke test timed out');app.exit(2)},45000);
