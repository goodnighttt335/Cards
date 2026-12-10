// Real renderer + IPC checks with disposable local data and silent audio playback.
const { app, ipcMain } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const repo = path.resolve(__dirname, '../..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cards-presentation-'));
app.setPath('userData', path.join(root, 'data'));
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const { emptyLibrary, NEW_REVIEW, DAY_MS } = require(path.join(repo, 'desktop/dist/main/shared/types.js'));
const { Fsrs, Rating } = require(path.join(repo, 'desktop/dist/main/shared/fsrs.js'));
const { defaultSettings } = require(path.join(repo, 'desktop/dist/main/shared/settings.js'));
const englishBack = '/vəˈraɪ.ə.t̬i/ · noun\n品种，种类；变化，多样化\n\n' + Array(16).fill('the characteristic of often changing and being different:').join('\n') + '\n\nWhen planning meals, you need to think about variety and taste as well as nutritional value.\nSexual reproduction serves to create genetic variety.';
const japaneseBack = 'ねこ\n猫\n\n猫がいます。\n有一只猫。';
const cards = [ ['en', 'variety', englishBack], ['ja', '猫', japaneseBack] ].map(([id, front, back]) => ({id,deckId:'d',front,back,starred:false,review:new Fsrs().next({...NEW_REVIEW},Rating.GOOD,Date.now()),spellReview:{...NEW_REVIEW}}));
fs.mkdirSync(app.getPath('userData'),{recursive:true});
fs.writeFileSync(path.join(app.getPath('userData'),'library.json'),JSON.stringify({...emptyLibrary(),decks:[{id:'d',name:'展示测试',position:0,folderId:null,spellEnabled:true}],cards}));
fs.writeFileSync(path.join(app.getPath('userData'),'settings.json'),JSON.stringify({...defaultSettings(),shuffle:false,autoPlayAudio:false,spellInputMode:'keyboard'}));
let win, reads=0;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const evaluate=code=>win.webContents.executeJavaScript(code);
async function click(label){await evaluate(`(()=>{const b=${JSON.stringify(label)}==='开始学习'?document.querySelector('.deck-page .page-actions > button'):[...document.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith(${JSON.stringify(label)}));if(!b||b.disabled)throw Error('Missing/disabled '+${JSON.stringify(label)});b.click()})()`);await wait(100);}
async function type(text){await evaluate(`(()=>{const e=document.querySelector('.spell-keyboard');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(text)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`);await wait(30);}
app.on('browser-window-created',(_e,w)=>{win=w;w.hide();w.webContents.once('did-finish-load',()=>run().catch(async e=>{console.error(e);console.error(await evaluate('document.body.innerText'));app.exit(1)}));});
async function run(){
  await wait(200);
  ipcMain.removeHandler('audio:read');
  ipcMain.handle('audio:read',()=>{reads++;return {dataUrl:'data:audio/wav;base64,'};});
  await evaluate(`window.Audio=class { play(){return Promise.resolve()} pause(){} }; void 0;`);
  await click('展示测试');await click('开始学习');
  assert.equal(await evaluate("document.querySelector('.spell-meaning').textContent"),'品种，种类；变化，多样化');
  assert.equal(reads,0);
  await type('variety');await click('检查');await wait(150);
  assert.equal(reads,1,'English success should pronounce exactly once');
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.title==='星标')?.click()");await wait(100);
  assert.equal(reads,1,'rerender must not repeat success audio');
  await click('下一题');
  assert.equal(await evaluate("document.querySelector('.spell-meaning').textContent"),'猫');
  assert.equal(reads,1,'Japanese task must not pronounce before answering');
  await type('wrong');await click('检查');assert.equal(reads,1,'failure must not pronounce automatically');
  assert((await evaluate('document.body.innerText')).includes('正确拼写：ねこ'));
  await type('ね');
  assert(!(await evaluate('document.body.innerText')).includes('正确拼写：ねこ'),'typing first character must hide answer');
  await type('');
  assert(!(await evaluate('document.body.innerText')).includes('正确拼写：ねこ'),'erasing input must not reveal answer');
  await click('再看答案');
  assert((await evaluate('document.body.innerText')).includes('正确拼写：ねこ'));
  await click('改用拼块');
  await evaluate("[...document.querySelectorAll('.spell-tiles button')].find(b=>b.textContent.trim()==='ね').click()");await wait(50);
  assert(!(await evaluate('document.body.innerText')).includes('正确拼写：ねこ'),'first tile must hide answer');
  await click('改用键盘');await type('nope');await click('确认纠错');
  assert((await evaluate('document.body.innerText')).includes('正确拼写：ねこ'),'failed correction should show answer for another look');
  await type('ねこ');
  assert(!(await evaluate('document.body.innerText')).includes('正确拼写：ねこ'));
  await click('确认纠错');await wait(100);
  assert.equal(reads,2,'Japanese correction success should pronounce once');
  await click('稍后回测');await type('ねこ');await click('检查');await wait(100);
  assert.equal(reads,3,'independent retest should pronounce once');
  await click('下一题');await click('返回');
  await click('练习');await click('显示答案');
  assert.equal(await evaluate("document.querySelector('.english-definitions').open"),false);
  assert.equal(await evaluate("document.querySelector('.english-examples h2').textContent"),'例句');
  // Long definitions and examples must never move the ratings out of the viewport.
  for(const [width,height,scale] of [[1100,760,100],[900,600,130],[640,480,100]]){
    win.setContentSize(width,height);
    await evaluate(`document.documentElement.style.fontSize='${16*scale/100}px'`);await wait(100);
    await evaluate("document.querySelector('.english-definitions').open=true");
    const boxes=await evaluate(`(()=>{const r=document.querySelector('.ratings').getBoundingClientRect(),s=document.querySelector('.study-scroll');return {top:r.top,bottom:r.bottom,height:innerHeight,scrollable:s.scrollHeight>s.clientHeight}})()`);
    assert(boxes.top>=0&&boxes.bottom<=boxes.height,JSON.stringify({width,height,scale,...boxes}));
    assert(boxes.scrollable,'long answer should scroll inside its own region');
  }
  win.setContentSize(1100,760);
  await evaluate("document.documentElement.style.fontSize='16px';document.querySelector('.english-definitions').open=false;document.querySelector('.study-scroll').scrollTop=0");
  win.setPosition(-10000,-10000);win.webContents.setBackgroundThrottling(false);win.showInactive();await wait(200);
  const shot=await win.webContents.capturePage();if(!shot.isEmpty())fs.writeFileSync(path.join(root,'study.png'),shot.toPNG());
  console.log(JSON.stringify({ok:true,successAudioRequests:reads,cleanEnglishPrompt:true,cleanJapanesePrompt:true,ratingsVisibleAtThreeSizes:true,screenshot:path.join(root,'study.png')}));
  app.exit(0);
}
require(path.join(repo,'desktop/dist/main/main/main.js'));
setTimeout(()=>app.exit(2),30000);
