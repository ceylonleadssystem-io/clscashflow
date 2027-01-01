// Sign-in with our own server (scripts/server/pg-accounts.cjs). It offers the few parts of the Appwrite browser library that the pages use, under
// the same names, so no page changes: on our server scripts/server/deploy.sh puts this file in place of assets/appwrite-sdk.js, and the POS is
// built with it (pos-react/vite.config.js). The session is a cookie the page cannot read.
(function(){
  'use strict';
  async function call(action,body){
    var response=await fetch('/.netlify/functions/account',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(Object.assign({action:action},body))});
    var answer=await response.json().catch(function(){return{}});
    if(!response.ok||answer.ok===false)throw Object.assign(new Error(answer.error||'The server could not be reached. Please try again.'),{code:response.status});
    return answer;
  }
  function Client(){}
  Client.prototype.setEndpoint=Client.prototype.setProject=function(){return this};
  function Account(){}
  Account.prototype={
    get:async function(){return(await call('get')).user},
    create:async function(_id,email,password,name){return(await call('create',{email:email,password:password,name:name})).user},
    createEmailPasswordSession:async function(email,password){return(await call('signIn',{email:email,password:password})).user},
    createSession:async function(userId,secret){return(await call('redeem',{userId:userId,secret:secret})).user},
    deleteSession:async function(){await call('signOut')},
    createJWT:async function(){return{jwt:(await call('token')).jwt}},
    updateName:async function(name){return(await call('name',{name:name})).user},
    createRecovery:async function(email){await call('recover',{email:email})},
    updateRecovery:async function(userId,secret,password){await call('reset',{userId:userId,secret:secret,password:password})},
    // leaves the page for Google; the person comes back to `back`, signed in or with ?google=<why not>
    createOAuth2Session:async function(_provider,back){location.assign((await call('google',{back:back})).url)}
  };
  var WHY_NOT={cancelled:'Google sign-in was cancelled.',password:'This email address already has an account with a password. Please sign in with your password.',refused:'This Google account cannot be used here. Please use your email and password.',failed:'Google sign-in did not complete. Please try again.'};
  // for the pages with a Google button: is it set up on this server, and why it did not work
  var google={ready:async function(){try{return(await call('options')).google===true}catch(_){return false}},problem:function(){return WHY_NOT[new URLSearchParams(location.search).get('google')]||''}};
  globalThis.Appwrite={Client:Client,Account:Account,google:google,ID:{unique:function(){return''}}}; // the server chooses the id
})();
