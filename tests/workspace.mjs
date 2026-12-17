import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {normalizeRequest} from '../www/core.js'
import {workspaceCommand,mountWorkspace} from '../www/workspace.js'

function screen(options={}) {
  const {window}=new JSDOM('<main></main>',{url:'https://example.test/'})
  const root=window.document.querySelector('main')
  const shared=[],copied=[],messages=[]
  window.navigator.share=async data=>{shared.push(data)}
  const cleanup=mountWorkspace(root,{
    notify:message=>messages.push(message),copy:async text=>{copied.push(text)},
    back(){},listen:async()=>'Проверь меню',...options
  })
  const get=id=>root.querySelector('#ws-'+id)
  const click=id=>get(id).click()
  function type(text){
    get('text').value=text
    get('text').dispatchEvent(new window.Event('input'))
  }
  return {window,root,shared,copied,messages,cleanup,get,click,type}
}

test('explicit RU and EN requests keep the body as a draft',()=>{
  for (const [command,mode,text] of [
    ['Пульс, задача для компьютера: Проверь проект','pc','Проверь проект'],
    ['Задача для ПК — Открой YouTube','pc','Открой YouTube'],
    ['Задача для сайта исправь меню','web','исправь меню'],
    ['Открой задачу для ИИ','phone',''],
    ['Задача для телефона','phone',''],
    ['Task for my computer: Check tests','pc','Check tests'],
    ['Task for my site, Review headings','web','Review headings'],
    ['Task for my phone','phone',''],['AI task','phone','']
  ]) assert.deepEqual(workspaceCommand(normalizeRequest(command)),{mode,text})
  for (const other of [null,42,'','Открой сайт','Заметка задача для телефона','Ищу задачу для ПК',
    'Задача для сайтов','Task for my phones','{"task":"AI task"}','ChatGPT']) {
    assert.equal(workspaceCommand(other),null)
  }
})

test('preview is plain text, the only link is a clean ChatGPT URL after explicit copy',async()=>{
  const {get,click,type,shared,copied,root,cleanup}=screen({initial:{mode:'pc',text:'<img src=x>'}})
  assert.equal(get('pc').getAttribute('aria-pressed'),'true')
  assert.equal(get('text').value,'<img src=x>')
  click('review')
  assert.equal(root.querySelector('img'),null)
  assert.ok(get('prompt').textContent.includes('<img src=x>'))
  assert.ok(get('open').hidden)
  assert.deepEqual([shared,copied],[[],[]])
  click('edit')
  click('web')
  type('Исправь мобильное меню')
  click('review')
  const text=get('prompt').textContent
  for (const part of ['Сайт','Исправь мобильное меню','подключённые проекты','доступа нет','подтверждение']) {
    assert.ok(text.includes(part),part)
  }
  click('copy')
  await Promise.resolve()
  assert.deepEqual(copied,[text])
  assert.equal(get('open').hidden,false)
  assert.equal(get('open').href,'https://chatgpt.com/')
  assert.equal(get('open').rel,'noopener noreferrer')
  click('share')
  assert.deepEqual(shared,[{text}])
  click('edit')
  click('review')
  assert.ok(get('open').hidden)
  cleanup()
  assert.equal(root.childElementCount,0)
})

test('native mode has only copy and all examples can be edited before review',async()=>{
  const {get,click,type,shared,copied,cleanup}=screen({native:true})
  assert.equal(get('open'),null)
  assert.equal(get('share'),null)
  for(const mode of ['phone','pc','web']){
    click(mode)
    for(const id of ['first','second']){
      type('')
      click(id)
      const example=get(id).textContent
      assert.equal(get('text').value,example)
      click('review')
      assert.ok(get('prompt').textContent.includes(example))
      click('edit')
    }
  }
  type('Проверь шапку')
  click('mic')
  await Promise.resolve()
  assert.equal(get('text').value,'Проверь шапку Проверь меню')
  click('review')
  click('copy')
  assert.equal(copied.length,1)
  assert.deepEqual(shared,[])
  cleanup()
})

test('rejects credentials, private identifiers and links before preview and again at transfer',()=>{
  const {get,click,type,messages,shared,copied,cleanup}=screen()
  for (const unsafe of ['пароль тест','платёж','логин тест','токен тест','api_key=test',
    'https://name:test@example.org/', 'https://example.org/?x=test','example.org?a=test',
    'user@example.org','bearer abc','0 00 00 00','login demo','tok\u200ben=test','a'.repeat(2001)]) {
    type(unsafe)
    click('review')
    assert.ok(get('preview').hidden,unsafe)
    assert.ok(messages.pop())
  }
  type('Проверь документ')
  click('review')
  get('text').value='secret test'
  click('share')
  click('copy')
  assert.deepEqual([copied,shared],[[],[]])
  cleanup()
})

test('a late voice result cannot touch a new screen or send a request',async()=>{
  let finish
  const {root,click,get,shared,copied,cleanup}=screen({
    listen:status=>new Promise(resolve=>{
      status({message:'Слушаю…'})
      finish=resolve
    })
  })
  click('mic')
  assert.equal(get('status').textContent,'Слушаю…')
  cleanup()
  root.textContent='closed'
  finish('Сделай задачу')
  await Promise.resolve()
  assert.equal(root.textContent,'closed')
  assert.deepEqual([copied,shared],[[],[]])
})
