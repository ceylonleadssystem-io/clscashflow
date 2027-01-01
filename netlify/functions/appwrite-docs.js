'use strict';
const {headers,getUserFromEvent,getDocument,getDocumentStamp,listStamps,queryDocuments,upsertDocument,deleteDocument,newId,isAdmin,canRead,canWrite,sanitizeProfileWrite}=require('../lib/appwrite');
const {isDeepStrictEqual}=require('node:util');
const log=require('../lib/log').createLogger('appwrite-docs');
// An invited person is no member yet: with the secret from the link they may find that one invitation.
function askedByToken(path,options,row){if(!/^users\/[^/]+\/team$/.test(path)||row.data.status!=='pending')return false;return (Array.isArray(options&&options.filters)?options.filters:[]).some(function(f){return f&&f.field==='inviteToken'&&f.op==='=='&&!!f.value&&f.value===row.data.inviteToken})}
const {openEvent,packResponse}=require('../lib/gz');
function response(code,body){return{statusCode:code,headers:headers(),body:JSON.stringify(body)}}
function bodyOf(event){try{return JSON.parse(event.body||'{}')}catch(_){return{}}}
function itemTime(item){return Date.parse(item&&item.updatedAt||item&&item.createdAt||item&&item.at||item&&item.date||'')||0}
function mergeRows(remote,local){var rows=new Map();(remote||[]).forEach(function(item){var key=item&&item.id!=null?String(item.id):'value:'+JSON.stringify(item);rows.set(key,item)});(local||[]).forEach(function(item){var key=item&&item.id!=null?String(item.id):'value:'+JSON.stringify(item),old=rows.get(key);if(!old||itemTime(item)>=itemTime(old))rows.set(key,item)});return Array.from(rows.values())}
const POS_PATH=/^users\/[^/]+\/pos$/;
// What an administrator sets for a business: plan and price, limits and feature switches. Devices only read these, so the stored value always stays.
// A device that sent something else gets a newer time with it, so it takes over the stored value instead of sending its own again.
const ADMIN_SETTINGS=['plan','invoiceExtras','invoiceTax','subscription','features','locationFeatures'];
function keepAdminSettings(stored,payload){
  var was=stored&&stored.settings||{},now=payload.settings&&typeof payload.settings==='object'?payload.settings:{},kept=[];
  ADMIN_SETTINGS.forEach(function(key){
    if(isDeepStrictEqual(was[key],now[key]))return;
    if(was[key]===undefined)delete now[key];else now[key]=was[key];
    var meta=payload.syncMeta=Object.assign({},payload.syncMeta),times=meta.settings=Object.assign({},meta.settings);
    times[key]=new Date(Math.min(8.64e15,Math.max(Date.now(),(Date.parse(times[key]||'')||0)+1))).toISOString();
    kept.push(key);
  });
  if(kept.length)log.warn('device sent other admin-controlled settings, stored ones kept',{keys:kept});
}
function mergePosPayload(remote,local){remote=remote&&typeof remote==='object'?remote:{};local=local&&typeof local==='object'?local:{};var merged=Object.assign({},remote,local),arrays=['products','modifiers','customers','sales','users','locations','locationAudit','stockTransfers','timeEntries','cashShifts','supportAudit','categories','subcategories','inventory','stockMovements','voidOrders','openOrders','customerCommunications','appointments','memberships','prescriptions','medicineBatches','commissionPayments','vehicles','detailPackages','detailJobs'],deletedKeys=['products','modifiers','inventory','sales','saleReceipts','users','categories','subcategories','vehicles','detailPackages','detailJobs'];merged.deletedIds={};deletedKeys.forEach(function(key){merged.deletedIds[key]=Array.from(new Set([].concat(remote.deletedIds&&remote.deletedIds[key]||[],local.deletedIds&&local.deletedIds[key]||[]).map(String)))});arrays.forEach(function(key){if(key==='categories'){var removedNames=new Set(merged.deletedIds.categories.map(function(value){return String(value).trim().toLowerCase()}));merged.categories=Array.from(new Set([].concat(remote.categories||[],local.categories||[]))).filter(function(value){return!removedNames.has(String(value).trim().toLowerCase())});return}merged[key]=mergeRows(remote[key],local[key]);if(merged.deletedIds[key]){var removed=new Set(merged.deletedIds[key]);merged[key]=merged[key].filter(function(item){return!removed.has(String(item&&item.id))})}});var remoteSettings=remote.settings||{},localSettings=local.settings||{},remoteTimes=remote.syncMeta&&remote.syncMeta.settings||{},localTimes=local.syncMeta&&local.syncMeta.settings||{};merged.settings={};new Set(Object.keys(remoteSettings).concat(Object.keys(localSettings))).forEach(function(key){var rt=Date.parse(remoteTimes[key]||'')||0,lt=Date.parse(localTimes[key]||'')||0;merged.settings[key]=lt>=rt&&Object.prototype.hasOwnProperty.call(localSettings,key)?localSettings[key]:remoteSettings[key]});merged.syncMeta=Object.assign({},remote.syncMeta||{},local.syncMeta||{}, {settings:{}});new Set(Object.keys(remoteTimes).concat(Object.keys(localTimes))).forEach(function(key){merged.syncMeta.settings[key]=(Date.parse(localTimes[key]||'')||0)>=(Date.parse(remoteTimes[key]||'')||0)?localTimes[key]:remoteTimes[key]});merged.nextOrderSequence=Math.max(Number(remote.nextOrderSequence)||0,Number(local.nextOrderSequence)||0);return merged}
// Logs which client-supplied profile fields sanitizeProfileWrite removed (names only): privileged
// fields such as adminAccess/role/ownerUid are reset so users cannot self-escalate.
function logStripped(path,before,after){if(path!=='users')return;var stripped=before.filter(function(k){return!(k in after)});if(stripped.length)log.warn('privileged profile fields stripped',{fields:stripped})}
async function replaceCollection(path,docs,user){
  docs=Array.isArray(docs)?docs:[];
  var existing=await queryDocuments(path,{fetchLimit:5000});
  var removed=0;
  for(const row of existing){if(await canWrite(path,row.id,row.data||{},user)){await deleteDocument(path,row.id);removed++}}
  for(const row of docs){
    var doc=row&&typeof row==='object'?row:{};
    var id=String(doc.id||newId('doc'));
    var data=doc.data&&typeof doc.data==='object'?doc.data:{};
    if(!await canWrite(path,id,data,user))throw Object.assign(new Error('Not allowed.'),{statusCode:403});
    await upsertDocument(path,id,data,false);
  }
  log.info('collection replaced',{path:path.replace(/^users\/[^/]+/,'users/{uid}'),removed:removed,written:docs.length});
}
async function handle(event){
  if(event.httpMethod==='OPTIONS')return response(204,{});if(event.httpMethod!=='POST')return response(405,{ok:false,error:'Method not allowed'});
  try{var b=bodyOf(event),action=String(b.action||''),path=String(b.path||'').replace(/^\/+|\/+$/g,''),id=String(b.id||''),data=b.data&&typeof b.data==='object'?b.data:{};if(!path)throw new Error('Missing document path.');
    var publicInvite=action==='get'&&id&&/^users\/[^/]+\/team$/.test(path);if(publicInvite){var invite=await getDocument(path,id);if(!invite)return response(200,{ok:true,exists:false,doc:null});var d=invite.data||{},valid=String(d.inviteToken||id)===id&&String(d.status||'pending')==='pending'&&(!d.expiresAt||Date.parse(d.expiresAt)>Date.now());return response(200,{ok:true,exists:valid,doc:valid?{id:invite.id,data:{email:d.email||'',role:d.role||'',status:d.status||'',ownerUid:d.ownerUid||'',inviteToken:id,expiresAt:d.expiresAt||''}}:null});}
    var user=await getUserFromEvent(event);if(!user)return response(401,{ok:false,error:'Please sign in again.'});
    if(action==='get'){var doc=await getDocument(path,id);if(!doc)return response(200,{ok:true,exists:false,doc:null});if(!await canRead({path,id:doc.id,data:doc.data},user))return response(403,{ok:false,error:'Not allowed.'});return response(200,{ok:true,exists:true,doc,stamp:doc.stamp||''});}
    if(action==='stamps'){if(!await canRead({path,id:'',data:{}},user))return response(403,{ok:false,error:'Not allowed.'});var all=await listStamps(path,b.limit),map={};all.forEach(function(v,k){map[k]=v});return response(200,{ok:true,stamps:map});}
    if(action==='stamp'){var head=await getDocumentStamp(path,id);if(!head.exists)return response(200,{ok:true,exists:false,stamp:''});if(!await canRead({path,id,data:{ownerUid:head.ownerUid}},user))return response(403,{ok:false,error:'Not allowed.'});return response(200,{ok:true,exists:true,stamp:head.stamp});}
    if(action==='query'){var docs=await queryDocuments(path,b.options||{}),allowed=[];for(const row of docs)if(askedByToken(path,b.options,row)||await canRead({path,id:row.id,data:row.data},user))allowed.push(row);log.info('query rows',{read:docs.length,returned:allowed.length});return response(200,{ok:true,docs:allowed});}
    if(action==='bulkGet'){
      var profile=await getDocument(path,id);
      if(profile&&!await canRead({path,id:profile.id,data:profile.data},user))return response(403,{ok:false,error:'Not allowed.'});
      var names=Array.isArray(b.collections)?b.collections.map(function(name){return String(name||'').replace(/[^\w-]/g,'')}).filter(Boolean):[];
      var collections={};
      for(const name of names){
        var rows=await queryDocuments(path+'/'+id+'/'+name,{fetchLimit:5000}),allowedRows=[];
        for(const row of rows)if(await canRead({path:path+'/'+id+'/'+name,id:row.id,data:row.data},user))allowedRows.push(row);
        collections[name]=allowedRows;
      }
      return response(200,{ok:true,profile:profile||null,collections});
    }
    if(action==='bulkReplace'){
      if(!id)throw new Error('Missing document id.');
      if(POS_PATH.test(path)||Object.keys(b.collections||{}).some(function(name){return POS_PATH.test(path+'/'+id+'/'+name.replace(/[^\w-]/g,''))}))return response(403,{ok:false,error:'Not allowed.'}); // POS data is merged, never replaced
      var before=Object.keys(data);data=await sanitizeProfileWrite(path,id,data,user);
      logStripped(path,before,data);
      if(!await canWrite(path,id,data,user))return response(403,{ok:false,error:'Not allowed.'});
      var payload=b.collections&&typeof b.collections==='object'?b.collections:{};
      for(const name of Object.keys(payload)){
        var safeName=String(name||'').replace(/[^\w-]/g,'');
        if(!safeName)continue;
        await replaceCollection(path+'/'+id+'/'+safeName,payload[name],user);
      }
      // Commit the profile/version marker last. A failed collection write must
      // never make an incomplete workspace look like a valid cloud snapshot.
      var saved=await upsertDocument(path,id,data,true);
      return response(200,{ok:true,doc:saved});
    }
    if(action==='set'||action==='update'||action==='add'){id=id||newId('doc');var beforeKeys=Object.keys(data);data=await sanitizeProfileWrite(path,id,data,user);logStripped(path,beforeKeys,data);var current=await getDocument(path,id);if(!await canWrite(path,id,data,user,current))return response(403,{ok:false,error:'Not allowed.'});var posMain=id==='main'&&POS_PATH.test(path);if(posMain&&(!data.payload||typeof data.payload!=='object'))delete data.payload;if(posMain&&data.payload){delete data.payload.__delete;var storedPos=current&&current.data&&current.data.payload;if(storedPos)data.payload=mergePosPayload(storedPos,data.payload);keepAdminSettings(storedPos,data.payload);
// sales history lives in monthly documents once a device declares it (salesSplit): the main document no longer carries it
if(data.payload.salesSplit)delete data.payload.sales}
    if(/^users\/[^/]+\/pos\/main\/sales$/.test(path)&&Array.isArray(data.rows)&&current&&current.data&&Array.isArray(current.data.rows))data.rows=mergeRows(current.data.rows,data.rows);var saved=await upsertDocument(path,id,data,action!=='set'||b.merge!==false||path==='users'||posMain,current);return response(200,{ok:true,doc:saved,stamp:saved.stamp||'',previousStamp:current&&current.stamp||''});}
    if(action==='delete'){var old=await getDocument(path,id);if(old&&((path==='users'||id==='main'&&POS_PATH.test(path))&&!await isAdmin(user)||!await canWrite(path,id,old.data,user)))return response(403,{ok:false,error:'Not allowed.'});await deleteDocument(path,id);return response(200,{ok:true});}
    return response(400,{ok:false,error:'Unsupported action.'});
  }catch(e){log.error('docs action threw',e);return response(e.statusCode||500,{ok:false,error:e.message||'Appwrite request failed.',closed:e.closed})}
}

// Wrapper keeps every response path logged in one place. Only the action and a path template
// (uids replaced by {uid}) are recorded, never ids beyond that or document data.
exports.handler=async function(event){
  var started=Date.now(),action='',tpl='',acceptGz=false;
  try{event=openEvent(event)}catch(e){log.warn('request body could not be unpacked',{error:e.message});return response(400,{ok:false,error:'The request could not be read.'})}
  try{var lb=bodyOf(event);acceptGz=lb.acceptGz===true;action=String(lb.action||'').slice(0,20);tpl=String(lb.path||'').replace(/^\/+|\/+$/g,'').split('/').map(function(seg,i){return i%2===1?'{id}':seg}).join('/').slice(0,80)}catch(_){}
  var res=await handle(event),ctx={action:action,path:tpl,status:res.statusCode,ms:Date.now()-started};
  if(res.statusCode===401||res.statusCode===403)log.warn('docs request denied',ctx);
  else if(res.statusCode>=500)log.error('docs request failed',ctx);
  else log.info('docs request',ctx);
  return packResponse(res,acceptGz);
};
