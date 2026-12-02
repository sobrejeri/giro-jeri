// Read-only authorization checks against production using dedicated test sessions.
const api='https://conteudo.turivabrasil.com';
const roles=['admin','operator'];
const required=['GUIDE_TEST_ADMIN_TOKEN','GUIDE_TEST_OPERATOR_TOKEN'];
if(required.some(key=>!process.env[key])){
 console.error('BLOCKED: configure the two short-lived, dedicated test account tokens as GitHub Actions secrets.');
 process.exit(2);
}
const routes=['/api/guide-destinations/admin','/api/guide-content/admin','/api/guide-resources/admin/pedra-furada','/api/feed/admin'];
async function request(path,token,expected,role){
 const response=await fetch(api+path,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});
 if(response.status!==expected)throw Error(role+' '+path+': expected '+expected+', received '+response.status);
 console.log('PASS:',role,path,response.status);
 return response;
}
for(const [i,role] of roles.entries()){
 const token=process.env[required[i]];
 const response=await request('/api/auth/me',token,200,role);
 const data=await response.json();
 if(data.user?.user_type!==role)throw Error('Unexpected account role: '+role);
 for(const route of routes)await request(route,token,role==='admin'?200:403,role);
 await request('/api/feed/my-likes',token,200,role);
}
console.log('PASS: authenticated admin/operator permission matrix; no production records modified.');
