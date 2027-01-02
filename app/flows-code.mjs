// Code calls /ui/code/ask with tool:'flows' instead of a task. The device route has already authenticated
// the person (including x-aq-act online). Listing and calling both require a current ticket and edit access.
// The coding model supplies only args. The MCP process supplies the project, chat and plan mode from its run.
export async function codeFlows({flowSay,codeAgents,users,listAgents,isTestAgent},who,b){
 const no=text=>({isError:true,text});
 if(!who?.id||who.disabled||!flowSay)return no('Flows is not available for this run.');
 const ticket=codeAgents.ticketAgents(b?.ticket,who.id),a=b?.agent;
 if(!ticket||typeof a!=='string'||!ticket.agents.includes(a)||ticket.project!==b.project)return no('Attach the agent to this Code project and start a new run.');
 if(!(await listAgents()).includes(a)||await isTestAgent(a)||!['edit','owner'].includes(users.level(who,a)))return no('You need edit access to this agent to use flows in Code.');
 if(!Object.hasOwn(b,'args'))return {tool:flowSay.TOOL};
 if(b.plan&&!['help','list','get','runs'].includes(b.args?.action))return no('Plan only. Leave Plan mode to draft, change or test a flow.');
 const chat=typeof b.chatId==='string'&&/^[\w-]{1,80}$/.test(b.chatId)?'code:'+b.chatId:null;
 return flowSay.call(a,b.args,{chat,user:who,by:who.name||who.id})}
