// Made-up flows every Flows test shares (flows-accept-*.test.mjs). Names, numbers and ids are invented.
export const LEADS={v:1,id:'fl_leads01',agent:'donna',name:'New leads',tz:'Asia/Jakarta',group:{waitSec:20},
 starts:[{id:'s1',on:'webhook',app:'typeform',map:{contact:'data.phone',name:'data.name',text:'data.message',id:'event_id'}},{id:'s2',on:'event',event:'message.in',platform:'whatsapp'},{id:'s3',on:'event',event:'message.in',platform:'telegram'}],
 steps:[
  {id:'a1',do:'look',reads:[{app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:'sheet-leads',range:'Leads!A:D'},as:'sheet',expect:'rows'},{app:'notion',tool:'query_database',args:{database_id:'db-notes'},as:'notes'}]},
  {id:'a2',do:'if',test:{found:['start.contact','sheet','notes']},then:[{id:'a3',do:'stop',why:'not a new lead'}],else:[]},
  {id:'a4',do:'agent',agent:'donna',job:'Score this lead from 0 to 100 and write a short, friendly reply.',reads:['start.name','start.text',{from:'notes',last:3}],gives:{score:{type:'number',min:0,max:100},reply:{type:'text',max:900}}},
  {id:'a5',do:'if',test:{gte:['a4.score',70]},
   then:[{id:'a6',do:'send',app:'slack',to:'#sales',text:'{start.name}: {a4.score}. {start.text}'},
    {id:'a7',do:'ask',question:'Send this reply to {start.name}?',show:'a4.reply',edit:true},
    {id:'a8',do:'send',app:'whatsapp',to:'{start.contact}',text:'{a7.text}',freshHours:24}],
   else:[{id:'a9',do:'send',app:'google',tool:'google_sheets',args:{action:'append',spreadsheet:'sheet-leads',range:'Call later!A:D',values:[['{start.name}','{start.contact}','{a4.score}']]}}]}]};
export const SHOP={v:1,id:'fl_shop01',agent:'hanna',name:'Shop check',starts:[{id:'s1',on:'time',every:60,between:['08:00','20:00']}],
 steps:[{id:'a1',do:'look',reads:[{app:'shopee',tool:'list_orders',args:{status:'paid'},as:'shopee'},{app:'tokopedia',tool:'list_orders',args:{status:'paid'},as:'tokopedia'}]},
  {id:'a2',do:'script',title:'Compare stock',run:'python3 flows/stock.py',with:{shopee:'{shopee}',tokopedia:'{tokopedia}'},gives:{low:{type:'list',max:20},count:{type:'number',min:0}},timeoutSec:60},
  {id:'a3',do:'if',test:{gt:['a2.count',0]},then:[{id:'a4',do:'send',app:'telegram',to:'-1000000000001:5',text:'{a2.count} products run low: {a2.low}'}],else:[{id:'a5',do:'stop',why:'nothing runs low'}]}]};
export const MORNING={v:1,id:'fl_morn01',agent:'donna',name:'Morning numbers',starts:[{id:'s1',on:'time',at:['08:00'],days:[1,2,3,4,5]}],
 steps:[{id:'a1',do:'look',reads:[{app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:'sheet-sales',range:'Day!A:F'},as:'sales',expect:'rows'}]},
  {id:'a2',do:'agent',job:'Say in 3 lines what changed since yesterday.',reads:[{from:'sales',last:14}],gives:{text:{type:'text',max:600}},think:'low',maxTokens:6000},
  {id:'a3',do:'send',app:'telegram',to:'-1000000000001',text:'{a2.text}'},{id:'a4',do:'send',app:'slack',to:'#numbers',text:'{a2.text}'}]};
export const RELEASE={v:1,id:'fl_rel01',agent:'default',name:'Release notes',starts:[{id:'s1',on:'webhook',app:'github',map:{id:'delivery',text:'release.body',name:'release.name'}}],
 steps:[{id:'a1',do:'agent',mode:'work',agent:'default',job:'Read the changes and write release notes for customers.',reads:['start.name','start.text'],tools:['web'],gives:{notes:{type:'text',max:4000},kind:{type:'choice',options:['big','small']}},think:'high',maxTokens:60000},
  {id:'a2',do:'if',test:{eq:['a1.kind','big']},then:[{id:'a3',do:'ask',question:'Where should these notes go?',show:'a1.notes',edit:true,options:['Blog','Email','Nowhere']},{id:'a4',do:'if',test:{eq:['a3.choice','Nowhere']},then:[{id:'a5',do:'stop',why:'you said nowhere'}],else:[]}],else:[]},
  {id:'a6',do:'send',app:'notion',tool:'create_page',args:{parent:'page-releases',title:'{start.name}',body:'{a1.notes}'}}]};
export const ROWS={v:1,id:'fl_rows01',agent:'hanna',name:'Follow up quotes',starts:[{id:'s1',on:'rows',app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:'sheet-quotes',range:'Quotes!A:E'},key:'Quote',map:{contact:'Phone number',name:'Customer'},every:5}],
 steps:[{id:'a1',do:'if',test:{and:[{has:['start.data.Status',['sent','open']]},{not:{empty:'start.contact'}}]},then:[{id:'a2',do:'send',app:'whatsapp',to:'{start.contact}',text:'Hi {start.name}, did the quote {start.data.Quote} reach you?',freshHours:24}],else:[{id:'a3',do:'stop',why:'the quote is closed'}]}]};
export const PAID={v:1,id:'fl_paid01',agent:'hanna',name:'Paid orders',starts:[{id:'s1',on:'event',event:'payment.paid'},{id:'s2',on:'hand'}],
 steps:[{id:'a1',do:'send',app:'google',tool:'google_sheets',args:{action:'append',spreadsheet:'sheet-orders',range:'Paid!A:C',values:[['{start.id}','{start.name}','{start.data.total}']]}},{id:'a2',do:'send',app:'slack',to:'#orders',text:'Paid: {start.name}'}]};
// a first draft the way an agent writes it from one spoken sentence: three things are still open
export const SKETCH={v:1,agent:'donna',name:'New leads',starts:[{id:'s1',on:'event',event:'message.in',platform:'whatsapp'}],
 steps:[{id:'a1',do:'look',reads:[{app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:{todo:'Which sheet holds your leads?',options:[{label:'Leads 2027',value:'sheet-leads'},{label:'Customers',value:'sheet-cust'}]},range:'A:D'},as:'sheet'}]},
  {id:'a2',do:'agent',job:'Score this lead from 0 to 100.',reads:['start.text'],gives:{score:{type:'number',min:0,max:100}}},
  {id:'a3',do:'if',test:{gte:['a2.score',{todo:'From which score do you want to hear about it?',options:[60,70,80]}]},then:[{id:'a4',do:'send',app:'slack',to:{todo:'Which Slack channel?'},text:'{start.name}: {a2.score}'}],else:[]}]};
// every morning, each open quote that is older than 3 days: a friendly note, and two days later a last one
export const QUOTES={v:1,id:'fl_quot01',agent:'hanna',name:'Old quotes',starts:[{id:'s1',on:'rows',app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:'sheet-quotes',range:'Quotes!A:E'},key:'Quote',map:{contact:'Phone number',name:'Customer'},at:['09:00'],days:[1,2,3,4,5],where:{and:[{eq:['start.data.Status','open']},{older:['start.data.Sent',3]}]}}],
 steps:[{id:'a1',do:'send',app:'whatsapp',to:'{start.contact}',text:'Hi {start.name}, did the quote {start.data.Quote} reach you?'},{id:'a2',do:'wait',days:2},{id:'a3',do:'send',app:'whatsapp',to:'{start.contact}',text:'Hi {start.name}, can we still help you?'}]};
// somebody writes at night
export const NIGHT={v:1,id:'fl_nite01',agent:'donna',name:'Closed at night',starts:[{id:'s1',on:'event',event:'message.in',platform:'whatsapp'}],steps:[{id:'a1',do:'if',test:{or:[{hours:['18:00','09:00']},{days:[7]}]},then:[{id:'a2',do:'send',app:'whatsapp',to:'{start.contact}',text:'Thank you. We open at 09:00 and answer you then.'}],else:[{id:'a3',do:'stop',why:'we are open'}]}]};
// tell me once when the website goes down
export const DOWN={v:1,id:'fl_down01',agent:'donna',name:'Website watch',starts:[{id:'s1',on:'time',every:5}],steps:[{id:'a1',do:'look',reads:[{app:'web',tool:'get',args:{url:'https://www.example.com/'},as:'site'}]},{id:'a2',do:'if',test:{eq:['site.ok',false]},once:true,then:[{id:'a3',do:'send',app:'telegram',to:'me',text:'The website is down.'}],else:[]}]};
export const FLOWS=[LEADS,SHOP,MORNING,RELEASE,ROWS,PAID,QUOTES,NIGHT,DOWN];
