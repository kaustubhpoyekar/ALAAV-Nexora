const $ = (selector, root=document) => root.querySelector(selector);
const $$ = (selector, root=document) => [...root.querySelectorAll(selector)];
const config = window.ALAAV_CONFIG || {};
const configured = Boolean(config.apiBase && config.cognitoDomain && config.clientId && config.redirectUri);
const labels = {open:'Open',claimed:'In progress',resolved:'Resolved',urgent:'Urgent',high:'High',standard:'Standard'};
const needs = {cold:'Cold exposure',shelter:'Needs shelter',food:'Food / water',injured:'Injured / unwell',danger:'Immediate danger'};
const animals = {Dog:'🐕',Puppy:'🐶',Cat:'🐈',Cattle:'🐄',Other:'🐾'};
const routes = {overview:'Dashboard',reports:'Rescue board',map:'Rescue map',report:'New report',volunteer:'Volunteer portal',care:'Winter care guide',about:'AWS architecture'};
const defaultCenter = [19.15, 72.95]; // Mumbai region, a map starting view only.
let reports=[], nextCursor=null, token=null, claims=null, activeDetail=null, loading=false, apiReady=false, loaded=false;
let activeRoute='overview', reportMap=null, markerLayer=null, pickerMap=null, pickerMarker=null, pendingFocus=null;
const mapMarkers=new Map();
const escape = (v='') => String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safePhoto = url => typeof url === 'string' && /^https:\/\//.test(url) ? escape(url) : '';
const priority = (type,need) => need==='danger'||need==='injured'?'urgent':need==='cold'||(type==='Puppy'&&need==='shelter')?'high':'standard';
const chip = label => '<span class="status-chip '+escape(label)+'">'+escape(labels[label]||label)+'</span>';
const formatDate = value => {const d=new Date(value); return isNaN(d)?'Unknown':new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}).format(d)};
const validPin = (lat,lng) => typeof lat==='number'&&typeof lng==='number'&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180;
const hasPin = item => validPin(item.latitude,item.longitude);
const pinKind = item => item.status==='resolved'?'resolved':item.priority==='urgent'?'urgent':item.priority==='high'?'high':'standard';
function toast(message){const t=$('#toast');t.textContent=message;t.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.hidden=true,5500)}
function jwtPayload(jwt){const part=jwt.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part.padEnd(Math.ceil(part.length/4)*4,'=')),c=>c.charCodeAt(0))))}
function validSession(){return Boolean(token&&claims&&claims.exp*1000>Date.now()&&claims.aud===config.clientId&&claims.token_use==='id')}
function forgetSession(){token=null;claims=null;reports=reports.map(({isMine,...r})=>r);sessionStorage.removeItem('alaav-token')}
function updateConnection(state){
  apiReady=state==='connected';
  $('#mode-pill').innerHTML='<i></i> '+(state==='connected'?'AWS connected':state==='error'?'AWS unavailable':'Connecting');
  $('#mode-pill').classList.toggle('cloud',apiReady);
  $('#architecture-mode').textContent=apiReady?'Both the public website and its rescue API are hosted on AWS. The rescue map uses OpenStreetMap tiles.':state==='error'?'Website delivered by AWS; the rescue API is not currently reachable.':'Website delivered by AWS; checking the rescue API.';
}
async function api(path,options={}){
  if(!configured)throw Error('Missing AWS configuration. Deploy the public SAM template.');
  const requiresAuth=path.startsWith('/volunteer/')||options.method==='PATCH';
  const headers={...(options.body?{'Content-Type':'application/json'}:{}),...options.headers};
  if(requiresAuth){
    if(!validSession()){forgetSession();updateAuth();throw Error('Your volunteer session has expired. Please sign in again.')}
    headers.Authorization='Bearer '+token;
  }
  const response=await fetch(config.apiBase.replace(/\/$/,'')+path,{...options,headers});
  let result;try{result=await response.json()}catch{result={}}
  if(!response.ok){
    if(requiresAuth&&response.status===401){forgetSession();updateAuth();}
    throw Error(result.message||'Request failed ('+response.status+')');
  }
  return result;
}
function row(item,showPriority=true){
  return '<div class="recent-row"><span class="animal-icon">'+(animals[item.animalType]||animals.Other)+'</span><div class="recent-main"><strong>'+escape(item.animalType)+' · '+escape(needs[item.need]||item.need)+'</strong><small>'+escape(item.location)+(hasPin(item)?' · Map pin':'')+'</small></div>'+chip(showPriority?item.priority:item.status)+'<button class="text-button" data-detail="'+escape(item.id)+'" aria-label="View rescue case">↗</button></div>';
}
function metric(name,value,icon,cls,help){
  return '<article class="metric"><div class="metric-top">'+escape(name)+'<span class="metric-icon '+cls+'">'+icon+'</span></div><div class="metric-value">'+value+'</div><small>'+escape(help)+'</small></article>';
}
function render(){
  const total=reports.length, open=reports.filter(r=>r.status==='open').length, claimed=reports.filter(r=>r.status==='claimed').length, resolved=reports.filter(r=>r.status==='resolved').length, urgent=reports.filter(r=>r.priority==='urgent'&&r.status!=='resolved').length;
  const pinned=reports.filter(hasPin).length;
  $('#nav-count').textContent=open;
  $('#scope-label').textContent=loaded?'AWS reports loaded in this session'+(nextCursor?' · More available':''):loading?'Loading rescue reports…':'No live reports loaded';
  $('#metrics').innerHTML=[metric('Total reports',loaded?total:'—','▤','','Loaded cases'),metric('Open cases',loaded?open:'—','◷','orange','Awaiting a volunteer'),metric('Urgent active',loaded?urgent:'—','!','red','Needs prompt attention'),metric('Resolved',loaded?resolved:'—','✓','','Completed cases')].join('');
  $('#recent-list').innerHTML=reports.slice(0,4).map(r=>row(r)).join('')||'<p>'+ (loaded?'No reports yet. Create the first report to get started.':'Live reports will appear here when the API is available.')+'</p>';
  const p1=total?resolved/total*100:0,p2=total?(resolved+claimed)/total*100:0;
  $('#progress-chart').innerHTML='<div class="chart-top"><div class="donut" role="img" aria-label="'+Math.round(p1)+' percent resolved" style="background:conic-gradient(#79d8ab 0 '+p1+'%,#d9ae79 '+p1+'% '+p2+'%,#353d43 '+p2+'% 100%)"><div class="donut-inner"><strong>'+(loaded?Math.round(p1)+'%':'—')+'</strong><small>resolved</small></div></div><div class="legend">'+[['#79d8ab','Resolved',resolved],['#d9ae79','In progress',claimed],['#353d43','Open',open]].map(([color,name,count])=>'<div class="legend-row"><i style="background:'+color+'"></i>'+name+'<strong>'+(loaded?count:'—')+'</strong></div>').join('')+'</div></div>';
  $('#map-overview-count').textContent=loaded?pinned+' of '+total+' loaded reports include a location pin.':'Location pins will appear once reports are loaded.';
  renderBoard();renderVolunteer();if(activeRoute==='map')renderMap();
}
function renderBoard(){
  const q=$('#search').value.trim().toLowerCase(),status=$('#status-filter').value,pr=$('#priority-filter').value;
  const filtered=reports.filter(r=>(status==='all'||r.status===status)&&(pr==='all'||r.priority===pr)&&[r.id,r.animalType,r.location,r.condition,needs[r.need]].some(v=>String(v||'').toLowerCase().includes(q)));
  $('#board-summary').textContent=loaded?filtered.length+' of '+reports.length+' loaded reports'+(nextCursor?' · Additional reports available':''):'No live data loaded';
  $('#report-grid').innerHTML=filtered.map(r=>'<article class="panel report-card"><div class="card-head"><span class="animal-icon">'+(animals[r.animalType]||animals.Other)+'</span>'+chip(r.priority)+'</div>'+(safePhoto(r.photoUrl)?'<img class="report-photo" src="'+safePhoto(r.photoUrl)+'" alt="Reported animal" loading="lazy">':'')+'<div><h2>'+escape(r.animalType)+' · '+escape(needs[r.need]||r.need)+'</h2><p>⌖ '+escape(r.location)+(hasPin(r)?' · Pin available':'')+'</p></div><p>'+escape(r.condition.slice(0,100))+(r.condition.length>100?'…':'')+'</p><div class="card-footer">'+chip(r.status)+'<small>'+escape(formatDate(r.createdAt))+'</small></div><button class="button outline details-btn" data-detail="'+escape(r.id)+'">View case →</button>'+(hasPin(r)?'<button class="text-button" data-focus="'+escape(r.id)+'">⌖ Locate on map</button>':'')+'</article>').join('')||'<div class="panel empty"><h2>'+(loaded?'No matching reports':'Waiting for AWS reports')+'</h2><p>'+(loaded?'Try a different filter or create a report.':'Refresh when the rescue API is available.')+'</p></div>';
  $('#load-more').hidden=!nextCursor;
}
async function refresh(more=false){
  if(loading)return;
  loading=true;$('#load-more').disabled=true;$('#map-load-more').disabled=true;
  try {
    if(token&&!validSession()){forgetSession();updateAuth();more=false;}
    const path=validSession()?'/volunteer/reports':'/reports';
    const result=await api(path+(more&&nextCursor?'?cursor='+encodeURIComponent(nextCursor):''));
    if(!Array.isArray(result.items))throw Error('Unexpected AWS response.');
    reports=more?[...reports,...result.items.filter(i=>!reports.some(r=>r.id===i.id))]:result.items;
    nextCursor=result.nextCursor||null;reports.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));loaded=true;updateConnection('connected');render();if(activeRoute==='map'&&!more)fitPins();
  }catch(e){updateConnection('error');toast('Could not load reports: '+e.message);render()}
  finally{loading=false;$('#load-more').disabled=false;$('#map-load-more').disabled=false}
}
function renderVolunteer(){
  const signedIn=validSession();
  $('#volunteer-login').hidden=signedIn;$('#volunteer-dashboard').hidden=!signedIn;
  if(!signedIn)return;
  $('#volunteer-name').textContent=claims.email||'Volunteer signed in';
  const mine=reports.filter(r=>r.isMine&&r.status==='claimed'),open=reports.filter(r=>r.status==='open'),urgent=open.filter(r=>r.priority==='urgent');
  $('#volunteer-metrics').innerHTML=[metric('My active cases',mine.length,'✓','','Assigned to you'),metric('Available cases',open.length,'◷','orange','Waiting for help'),metric('Urgent available',urgent.length,'!','red','Prompt response')].join('');
  $('#my-cases').innerHTML=mine.map(r=>row(r,false)).join('')||'<p>You have no claimed cases in the loaded reports.</p>';
  $('#available-cases').innerHTML=[...open].sort((a,b)=>Number(b.priority==='urgent')-Number(a.priority==='urgent')).slice(0,8).map(r=>row(r)).join('')||'<p>No open cases in the loaded reports.</p>';
}
function route(){
  const name=location.hash.slice(1);activeRoute=Object.hasOwn(routes,name)?name:'overview';
  $$('.view').forEach(v=>v.hidden=v.id!=='view-'+activeRoute);
  $$('[data-route]').forEach(a=>{const active=a.dataset.route===activeRoute;a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
  $('#breadcrumb').textContent=routes[activeRoute];$('.sidebar').classList.remove('open');$('#mobile-menu').setAttribute('aria-expanded','false');window.scrollTo({top:0,behavior:'instant'});
  if(activeRoute==='map'){initRescueMap();renderMap(!pendingFocus);if(pendingFocus){const id=pendingFocus;pendingFocus=null;focusExistingPin(id);}}
  if(activeRoute==='report'){initPicker();if(pickerMap)requestAnimationFrame(()=>pickerMap.invalidateSize());}
  if(activeRoute==='volunteer'){updateAuth();renderVolunteer();}
}
function createMap(id,messageId){
  if(!window.L){$(messageId).textContent='Map library unavailable. Use manual coordinates or the case list.';return null;}
  const map=L.map(id,{maxZoom:19,zoomControl:true}).setView(defaultCenter,10);
  const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'});
  tiles.on('tileerror',()=>{$(messageId).textContent='Map tiles could not load. You can still use available pins or enter coordinates manually.'});
  tiles.on('load',()=>{if($(messageId).textContent.startsWith('Map tiles could not load'))$(messageId).textContent='';});
  tiles.addTo(map);return map;
}
function makeIcon(kind){
  return L.divIcon({className:'rescue-pin',html:'<span class="'+kind+'-pin"></span>',iconSize:[29,29],iconAnchor:[14,28],popupAnchor:[0,-30]});
}
function initRescueMap(){
  if(reportMap)return;
  reportMap=createMap('rescue-map','#map-message');
  if(reportMap)markerLayer=L.layerGroup().addTo(reportMap);
}
function mapCases(){
  const filter=$('#map-filter').value;
  return reports.filter(hasPin).filter(r=>filter==='all'||(filter==='active'&&r.status!=='resolved')||(filter==='urgent'&&r.status!=='resolved'&&r.priority==='urgent')||(filter==='resolved'&&r.status==='resolved'));
}
function renderMap(fit=false){
  const cases=mapCases(),unmapped=reports.filter(r=>!hasPin(r)).length;
  $('#map-count').textContent=loaded?cases.length+' matching pins · '+unmapped+' loaded cases without coordinates':'Waiting for AWS report data';
  $('#map-list').innerHTML=cases.map(r=>'<div class="map-item"><i class="map-dot '+pinKind(r)+'-pin"></i><div class="map-item-info"><strong>'+escape(r.animalType)+' · '+escape(needs[r.need]||r.need)+'</strong><small>'+escape(r.location)+'</small></div><button class="text-button" data-focus="'+escape(r.id)+'">⌖ Focus</button><button class="text-button" data-detail="'+escape(r.id)+'" aria-label="Open case">↗</button></div>').join('')||'<div class="map-empty">No pinned sightings match this filter. Reports without coordinates remain on the rescue board.</div>';
  $('#map-load-more').hidden=!nextCursor;
  if(!reportMap)return;
  markerLayer.clearLayers();mapMarkers.clear();
  for(const item of cases){
    const marker=L.marker([item.latitude,item.longitude],{icon:makeIcon(pinKind(item)),title:item.animalType+' · '+item.location}).addTo(markerLayer);
    const popup=document.createElement('div'),heading=document.createElement('strong'),desc=document.createElement('p'),button=document.createElement('button');
    heading.textContent=item.animalType+' · '+(needs[item.need]||item.need);
    desc.textContent=item.location+' · '+(labels[item.status]||item.status);
    button.className='button primary';button.textContent='View rescue case';button.dataset.detail=item.id;
    popup.append(heading,desc,button);marker.bindPopup(popup);mapMarkers.set(item.id,marker);
  }
  requestAnimationFrame(()=>{reportMap.invalidateSize();if(fit)fitPins()});
}
function fitPins(){
  if(!reportMap)return;
  const cases=mapCases();
  if(cases.length===1)reportMap.setView([cases[0].latitude,cases[0].longitude],16);
  else if(cases.length>1)reportMap.fitBounds(cases.map(r=>[r.latitude,r.longitude]),{padding:[35,35],maxZoom:15});
}
function focusCase(id){
  const item=reports.find(r=>r.id===id&&hasPin(r));if(!item)return;
  $('#map-filter').value='all';
  if(activeRoute!=='map'){pendingFocus=id;location.hash='map';}
  else{renderMap();focusExistingPin(id);}
}
function focusExistingPin(id){
  const item=reports.find(r=>r.id===id&&hasPin(r));if(!item||!reportMap)return;
  requestAnimationFrame(()=>{reportMap.invalidateSize();reportMap.setView([item.latitude,item.longitude],16);mapMarkers.get(id)?.openPopup();});
}
function initPicker(){
  if(pickerMap)return;
  pickerMap=createMap('picker-map','#pin-message');
  if(!pickerMap)return;
  pickerMap.on('click',event=>setPin(event.latlng.lat,event.latlng.lng,'Pin placed. Confirm this is the public animal sighting.'));
  const coords=readPin();if(coords)drawPicker(coords.latitude,coords.longitude,true);
}
function readPin(){
  const a=$('#pin-lat').value,b=$('#pin-lng').value;
  if(a===''&&b==='')return null;
  const lat=Number(a),lng=Number(b);
  if(a===''||b===''||!validPin(lat,lng))return null;
  return {latitude:lat,longitude:lng};
}
function drawPicker(lat,lng,center=false){
  if(!pickerMap)return;
  const position=[lat,lng];
  if(!pickerMarker){
    pickerMarker=L.marker(position,{icon:makeIcon('selected'),draggable:true,title:'Selected animal location'}).addTo(pickerMap);
    pickerMarker.on('dragend',()=>{const point=pickerMarker.getLatLng();setPin(point.lat,point.lng,'Pin moved. Confirm the public animal location.');});
  } else pickerMarker.setLatLng(position);
  if(center)pickerMap.setView(position,17);
}
function setPin(lat,lng,message,center=false){
  lat=Math.max(-90,Math.min(90,lat));lng=((lng+180)%360+360)%360-180;
  $('#pin-lat').value=lat.toFixed(6);$('#pin-lng').value=lng.toFixed(6);
  $('#pin-consent').checked=false;
  $('#pin-message').textContent=message;
  drawPicker(Number($('#pin-lat').value),Number($('#pin-lng').value),center);
}
function clearPin(){
  $('#pin-lat').value='';$('#pin-lng').value='';$('#pin-consent').checked=false;
  if(pickerMap&&pickerMarker){pickerMap.removeLayer(pickerMarker);pickerMarker=null;}
  $('#pin-message').textContent='No map pin selected.';
}
$('#use-gps').onclick=()=>{
  if(!navigator.geolocation||!window.isSecureContext){$('#pin-message').textContent='GPS needs a secure HTTPS browser. Place the pin manually.';return;}
  const button=$('#use-gps');button.disabled=true;$('#pin-message').textContent='Requesting device location…';
  navigator.geolocation.getCurrentPosition(position=>{
    button.disabled=false;
    setPin(position.coords.latitude,position.coords.longitude,'GPS accuracy about '+Math.round(position.coords.accuracy)+' m. Move the pin if needed, then confirm.',true);
  },error=>{button.disabled=false;$('#pin-message').textContent='GPS unavailable: '+error.message+'. Place the pin manually instead.';},{enableHighAccuracy:true,timeout:15000,maximumAge:0});
};
$('#clear-pin').onclick=clearPin;
for(const id of ['#pin-lat','#pin-lng'])$(id).addEventListener('change',()=>{const p=readPin();if(p){setPin(p.latitude,p.longitude,'Coordinates entered. Confirm the public animal location.',true);}else{$('#pin-consent').checked=false;if(pickerMap&&pickerMarker){pickerMap.removeLayer(pickerMarker);pickerMarker=null;}$('#pin-message').textContent='Enter both valid coordinates, or clear the pin.';}});
$('#map-filter').onchange=()=>renderMap(true);
$('#fit-map').onclick=fitPins;
$('#map-load-more').onclick=()=>refresh(true);
function previewPriority(){
  const form=$('#animal-form'),type=form.animalType.value,need=form.need.value,p=priority(type,need);
  $('#priority-preview').innerHTML=chip(p)+'<p>'+(!need?'Select the animal and observed need to preview the response priority.':p==='urgent'?'Contact trained local help promptly. Do not rely solely on the report.':p==='high'?'Needs timely community attention.':'Can be coordinated through community care.')+'</p>';
}
async function preparePhoto(file){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024||file.size===0)throw Error('Choose a JPEG, PNG or WebP image up to 5 MB.');
  const bitmap=await createImageBitmap(file);
  try{
    const scale=Math.min(1,1400/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Image could not be prepared.')),'image/jpeg',.78));
  }finally{bitmap.close()}
}
let photoTask=Promise.resolve(null),previewUrl=null,photoEpoch=0;
function clearPhoto(){if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=null;photoEpoch++;$('#image-preview').hidden=true;$('#image-preview').removeAttribute('src');photoTask=Promise.resolve(null);}
$('#animal-image').addEventListener('change',e=>{
  clearPhoto();const file=e.target.files[0],epoch=photoEpoch;$('#photo-message').textContent='';
  photoTask=file?preparePhoto(file).then(blob=>{if(epoch!==photoEpoch)return null;previewUrl=URL.createObjectURL(blob);$('#image-preview').src=previewUrl;$('#image-preview').hidden=false;return blob;}).catch(err=>{if(epoch===photoEpoch){$('#photo-message').textContent=err.message;e.target.value='';}return null;}):Promise.resolve(null);
});
$('#animal-form').addEventListener('submit',async e=>{
  e.preventDefault();const form=e.currentTarget,submit=$('#submit-report'),msg=$('#form-message');msg.textContent='';msg.className='';submit.disabled=true;submit.textContent='Submitting…';
  try{
    const data=new FormData(form);let item={animalType:data.get('animalType'),need:data.get('need'),location:data.get('location').trim(),condition:data.get('condition').trim(),consent:data.get('consent')==='on'};
    if(item.location.length<3||item.condition.length<10)throw Error('Please enter a valid location and observation.');
    if(/(?:\+?91[\s-]?)?[6-9]\d{9}|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(item.location+' '+item.condition))throw Error('Remove phone numbers and email addresses from public text.');
    const pin=readPin();if($('#pin-lat').value!==''||$('#pin-lng').value!==''){
      if(!pin)throw Error('Enter valid coordinates or clear the pin.');
      if(!$('#pin-consent').checked)throw Error('Confirm the location pin may be made public.');
      Object.assign(item,pin,{pinConsent:true});
    }
    const photo=await photoTask;
    if(photo){const signed=await api('/uploads',{method:'POST',body:JSON.stringify({contentType:'image/jpeg'})});const payload=new FormData();Object.entries(signed.fields).forEach(([k,v])=>payload.append(k,v));payload.append('file',photo,'animal.jpg');const uploaded=await fetch(signed.url,{method:'POST',body:payload});if(!uploaded.ok)throw Error('Photo upload failed. Please try again.');item.uploadToken=signed.uploadToken}
    item=await api('/reports',{method:'POST',body:JSON.stringify(item)});
    form.reset();clearPhoto();clearPin();$('#char-count').textContent='0 / 600 characters';previewPriority();toast('Report submitted to AWS.');reports=[item,...reports.filter(r=>r.id!==item.id)];loaded=true;render();location.hash='reports';
  }catch(err){msg.textContent=err.message||'Could not submit report.';msg.className='error'}
  finally{submit.disabled=false;submit.innerHTML='Submit rescue report <span>→</span>'}
});
function showDetail(id){
  const item=reports.find(r=>r.id===id);if(!item)return;activeDetail=id;
  const signedIn=validSession();
  const actions=signedIn&&item.status==='open'?'<button class="button primary" data-update="claimed">Claim case</button>':signedIn&&item.status==='claimed'&&item.isMine?'<button class="button primary" data-update="resolved">Mark resolved</button><button class="button outline" data-update="open">Release claim</button>':item.status==='claimed'?'<p class="helper">This case is already assigned to a volunteer.</p>':'';
  const coords=hasPin(item)?'<div class="detail-block location-detail"><div><strong>Reported location pin</strong><small>'+item.latitude.toFixed(6)+', '+item.longitude.toFixed(6)+'</small></div><button class="button outline small" data-focus="'+escape(item.id)+'">View pin</button><a class="button outline small" href="https://www.google.com/maps/dir/?api=1&amp;destination='+encodeURIComponent(item.latitude+','+item.longitude)+'" target="_blank" rel="noopener noreferrer">Directions ↗</a></div>':'<p class="helper">This report has a text location only.</p>';
  $('#detail-content').innerHTML='<h2>'+escape(item.animalType)+' · '+escape(needs[item.need]||item.need)+'</h2><p class="muted">⌖ '+escape(item.location)+' · '+escape(formatDate(item.createdAt))+'</p><div class="detail-meta">'+chip(item.status)+chip(item.priority)+'</div>'+(safePhoto(item.photoUrl)?'<img src="'+safePhoto(item.photoUrl)+'" alt="Reported animal">':'')+coords+'<div class="detail-block"><strong>Original observation</strong><p>'+escape(item.condition)+'</p></div><div class="detail-block"><strong>'+(item.summarySource==='bedrock'?'AI-generated summary · verify against report':'Rules-based summary')+'</strong><p>'+escape(item.summary||item.condition)+'</p></div><p class="muted">Case ID: '+escape(item.id)+'</p>'+actions+(!signedIn&&item.status!=='resolved'?'<button class="button outline" data-volunteer>Volunteer login</button>':'');
  if(!$('#detail-dialog').open)$('#detail-dialog').showModal();
}
async function updateStatus(status,button){
  button.disabled=true;
  try{
    const updated=await api('/reports/'+encodeURIComponent(activeDetail),{method:'PATCH',body:JSON.stringify({status})});reports=reports.map(r=>r.id===updated.id?updated:r);render();showDetail(activeDetail);toast('Case updated.');
  }catch(e){toast(e.message);button.disabled=false}
}
function updateAuth(){
  $('#auth-button').textContent=validSession()?'Volunteer portal':'Volunteer login';renderVolunteer();
}
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
async function signIn(){
  if(!configured)throw Error('AWS website configuration is missing. Deploy the public template first.');
  const verifier=b64url(crypto.getRandomValues(new Uint8Array(48))),state=b64url(crypto.getRandomValues(new Uint8Array(24))),nonce=b64url(crypto.getRandomValues(new Uint8Array(24))),challenge=b64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  sessionStorage.setItem('alaav-oauth',JSON.stringify({verifier,state,nonce}));
  const query=new URLSearchParams({response_type:'code',client_id:config.clientId,redirect_uri:config.redirectUri,scope:'openid email',state,nonce,code_challenge:challenge,code_challenge_method:'S256'});
  location.href=config.cognitoDomain+'/oauth2/authorize?'+query;
}
async function finishLogin(){
  const query=new URLSearchParams(location.search);
  if(!configured||(!query.has('code')&&!query.has('error')))return;
  try{
    const saved=JSON.parse(sessionStorage.getItem('alaav-oauth')||'null');if(query.has('error'))throw Error(query.get('error_description')||'Sign-in failed.');
    if(!saved||saved.state!==query.get('state'))throw Error('Sign-in state mismatch. Please sign in again.');
    const body=new URLSearchParams({grant_type:'authorization_code',client_id:config.clientId,code:query.get('code'),redirect_uri:config.redirectUri,code_verifier:saved.verifier});
    const response=await fetch(config.cognitoDomain+'/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body});
    const result=await response.json();if(!response.ok||!result.id_token)throw Error('Could not complete sign-in.');
    const parsed=jwtPayload(result.id_token);
    if(parsed.nonce!==saved.nonce||parsed.aud!==config.clientId||parsed.token_use!=='id'||parsed.exp*1000<=Date.now())throw Error('Unexpected sign-in response.');
    token=result.id_token;claims=parsed;sessionStorage.setItem('alaav-token',token);toast('Volunteer signed in.');
  }catch(e){forgetSession();toast(e.message)}
  finally{sessionStorage.removeItem('alaav-oauth');history.replaceState({},'',location.pathname+'#volunteer')}
}
function openVolunteer(){
  if($('#detail-dialog').open)$('#detail-dialog').close();
  if(activeRoute==='volunteer')route();else location.hash='volunteer';
}
function signOut(){
  forgetSession();sessionStorage.removeItem('alaav-oauth');updateAuth();
  if(configured)location.href=config.cognitoDomain+'/logout?'+new URLSearchParams({client_id:config.clientId,logout_uri:config.redirectUri});
}
document.addEventListener('click',e=>{
  const detail=e.target.closest('[data-detail]'),update=e.target.closest('[data-update]'),focus=e.target.closest('[data-focus]');
  if(detail)showDetail(detail.dataset.detail);
  if(update)updateStatus(update.dataset.update,update);
  if(focus){if($('#detail-dialog').open)$('#detail-dialog').close();focusCase(focus.dataset.focus);}
  if(e.target.closest('[data-refresh]'))refresh();
  if(e.target.closest('[data-volunteer]'))openVolunteer();
});
$('#close-detail').onclick=()=>$('#detail-dialog').close();$('#auth-button').onclick=openVolunteer;
$('#start-auth').onclick=()=>signIn().catch(e=>toast(e.message));$('#sign-out').onclick=signOut;
$('#search').addEventListener('input',renderBoard);$('#status-filter').onchange=renderBoard;$('#priority-filter').onchange=renderBoard;$('#load-more').onclick=()=>refresh(true);
$('#animal-form').animalType.onchange=previewPriority;$('#animal-form').need.onchange=previewPriority;
$('#animal-form').condition.oninput=e=>$('#char-count').textContent=e.target.value.length+' / 600 characters';
$('#mobile-menu').onclick=()=>{const open=$('.sidebar').classList.toggle('open');$('#mobile-menu').setAttribute('aria-expanded',String(open))};
window.addEventListener('hashchange',route);
$('#date-line').textContent=new Intl.DateTimeFormat('en-IN',{dateStyle:'full'}).format(new Date()).toUpperCase();
try{token=sessionStorage.getItem('alaav-token');if(token){claims=jwtPayload(token);if(!validSession())forgetSession()}}catch{forgetSession()}
await finishLogin();updateAuth();route();previewPriority();render();await refresh();
