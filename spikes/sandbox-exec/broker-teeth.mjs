// Prueba adversaria del broker (decisión #55): la API angosta rechaza toda forma
// insegura con 400. El argv del `docker run` se arma SOLO desde campos tipados
// (buildSandboxArgs); no hay forma de inyectar --privileged, opciones de tmpfs
// ni montajes de host. Corre desde cak-node contra el broker (ver broker-smoke.sh).
const base = 'http://cak-exec-broker:8077/sandbox/run';
async function tryJob(name, job){
  const r = await fetch(base, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(job) });
  const b = await r.json();
  console.log(name, '-> HTTP', r.status, '|', JSON.stringify(b).slice(0,90));
  return r.status;
}
const s1 = await tryJob('image=--privileged ', { image:'--privileged', command:['sh','-lc','id'], timeoutMs:5000 });
const s2 = await tryJob('writableDir inject ', { image:'alpine', command:['sh','-lc','id'], writableDirs:['/w:rw,exec,suid'], timeoutMs:5000 });
const s3 = await tryJob('workdir inject     ', { image:'alpine', command:['sh','-lc','id'], workdir:'/w:x', timeoutMs:5000 });
console.log((s1===400 && s2===400 && s3===400) ? 'TEETH OK: el broker rechaza toda forma insegura con 400' : 'TEETH FALLO');
process.exit((s1===400&&s2===400&&s3===400)?0:1);
