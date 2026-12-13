// Yönetici sayfası (yalnızca site sahibi için). Şifre sunucuda ADMIN_KEY olarak durur; sayfada ya da kodda yazmaz.
export const ADMIN_HTML = `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>LikeSpot geçmişi</title>
<style>
body{font:15px system-ui,sans-serif;background:#121212;color:#eee;margin:0;padding:20px;max-width:1100px;margin-inline:auto}
h1{font-size:22px}h2{font-size:17px;margin:28px 0 8px;color:#1db954}
input,button,select{font:inherit;padding:8px 12px;border-radius:8px;border:1px solid #444;background:#222;color:#eee}
button{cursor:pointer;background:#1db954;color:#000;border:0}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #2a2a2a}
th{color:#aaa;font-weight:500}.w{color:#1db954}.l{color:#e0605a}.muted{color:#888}
.cards{display:flex;gap:12px;flex-wrap:wrap}.card{background:#1c1c1c;padding:12px 16px;border-radius:10px}.card b{display:block;font-size:22px}
</style></head><body>
<h1>LikeSpot geçmişi</h1>
<form id="f"><input id="k" type="password" placeholder="Yönetici şifresi" autocomplete="current-password">
<button>Aç</button> <span id="err" class="l"></span></form>
<div id="out" hidden>
<p><select id="mode"><option value="">Tüm modlar</option></select> <select id="days">
<option value="1">Son 24 saat</option><option value="7" selected>Son 7 gün</option><option value="30">Son 30 gün</option><option value="3650">Hepsi</option></select></p>
<div class="cards" id="cards"></div>
<h2>En çok oynanan şarkılar</h2><table id="top"></table>
<h2>En az bilinen (en az 3 kez çıkanlar)</h2><table id="hard"></table>
<h2>En çok bilinen (en az 3 kez çıkanlar)</h2><table id="easy"></table>
<h2>Son oynananlar</h2><table id="recent"></table>
</div>
<script>
const $=id=>document.getElementById(id);
const MODES={spotify:'Spotify',youtube:'YouTube Music',playlist:'Liste linki',both:'Spotify + YT Music',ost:'Oyun müzikleri',charts:'Hit şarkılar',gamequiz:'Oyun adını bul'};
for(const [k,v] of Object.entries(MODES)){const o=document.createElement('option');o.value=k;o.textContent=v;$('mode').appendChild(o);}
let key='';
function table(id,head,rows){const t=$(id);t.textContent='';const tr=document.createElement('tr');
 for(const h of head){const th=document.createElement('th');th.textContent=h;tr.appendChild(th);}t.appendChild(tr);
 if(!rows.length){const r=document.createElement('tr'),td=document.createElement('td');td.colSpan=head.length;td.className='muted';td.textContent='Henüz kayıt yok.';r.appendChild(td);t.appendChild(r);}
 for(const row of rows){const r=document.createElement('tr');for(const c of row){const td=document.createElement('td');
  if(c&&typeof c==='object'){td.textContent=c.text;td.className=c.cls||'';}else td.textContent=c;r.appendChild(td);}t.appendChild(r);}}
const pct=(w,n)=>Math.round(100*w/n)+'%';
async function load(){
 $('err').textContent='';
 const q=new URLSearchParams({days:$('days').value,mode:$('mode').value});
 const res=await fetch('/admin/data?'+q,{headers:{Authorization:'Bearer '+key}});
 if(!res.ok){$('err').textContent=res.status===401?'Şifre yanlış.':'Hata ('+res.status+').';$('out').hidden=true;return;}
 const d=await res.json();$('out').hidden=false;
 $('cards').textContent='';
 for(const [a,b] of [['Toplam tur',d.total],['Bilinen',d.won+' ('+(d.total?pct(d.won,d.total):'-')+')'],['Farklı şarkı',d.songs]]){
  const c=document.createElement('div');c.className='card';const bb=document.createElement('b');bb.textContent=b;c.append(bb,a);$('cards').appendChild(c);}
 const songRow=r=>[r.title,r.artist,r.n,r.won,pct(r.won,r.n)];
 const H=['Şarkı','Sanatçı','Kaç kez','Bilinen','Oran'];
 table('top',H,d.top.map(songRow));table('hard',H,d.hard.map(songRow));table('easy',H,d.easy.map(songRow));
 table('recent',['Saat','Mod','Şarkı','Sanatçı','Liste','Sonuç'],d.recent.map(r=>[
  new Date(r.t).toLocaleString('tr'),MODES[r.mode]||r.mode,r.title,r.artist,r.lists||'-',
  r.won?{text:'Bildi ('+(r.step+1)+'. ipucu)',cls:'w'}:{text:'Bilemedi',cls:'l'}]));
}
$('f').onsubmit=e=>{e.preventDefault();key=$('k').value;load();};
$('mode').onchange=$('days').onchange=()=>key&&load();
</script></body></html>`;
