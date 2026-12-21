/* SKYHUNT — resilient embedded live radar */
const worldView=$("#worldView"), homeView=$("#homeView"), nearbyView=$("#nearbyView"), collectionView=$("#collectionView"), passportView=$("#passportView");
const bottomBtns=[...document.querySelectorAll(".bottomNav button[data-view]")];
const worldStatus=$("#worldStatus"), worldCount=$("#worldCount");
const worldRadarFrame=$("#worldRadarFrame");
let worldMap=null;
let worldPlanes=[];
let selectedWorldAircraft=null;

function showV2View(name){
  const newsView=document.querySelector("#newsView");
  [homeView,worldView,nearbyView,collectionView,passportView,newsView].forEach(view=>view&&view.classList.remove("activeView"));
  const target={spin:homeView,world:worldView,nearby:nearbyView,collection:collectionView,passport:passportView,news:newsView}[name]||homeView;
  target.classList.add("activeView");
  bottomBtns.forEach(button=>button.classList.toggle("active",button.dataset.view===name));
  if(name==="world")initWorldMap();
  if(name==="nearby")initNearbyMap();
  if(name==="news")window.SKYHUNT_NEWS?.activate();
  if(name==="hangar")renderHangarV2();
  if(name==="passport")renderPassport();
  window.scrollTo({top:0,behavior:"smooth"});
}
bottomBtns.forEach(button=>button.addEventListener("click",()=>showV2View(button.dataset.view)));


let worldMarkers=null, worldLoad=0;
function addFlightTiles(map){
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{
    maxZoom:19,attribution:"&copy; OpenStreetMap contributors"
  }).addTo(map);
}
function addFlightMarker(layer,a,onClick){
  const heading=Number.isFinite(a.track)?a.track:0;
  const icon=L.divIcon({className:"",html:'<div class="radarPlane" style="transform:rotate('+ (heading-45) +'deg)">✈</div>',iconSize:[30,30],iconAnchor:[15,15]});
  const marker=L.marker([a.lat,a.lon],{icon}).addTo(layer);
  const label=document.createElement("span");
  label.textContent=a.flight||a.r||a.hex||"Aircraft";
  marker.bindTooltip(label);
  marker.on("click",onClick);
  return marker;
}
function fitWorldToAircraft(rows){
  if(!worldMap||!rows||!rows.length)return;
  const pts=rows
    .filter(a=>Number.isFinite(Number(a.lat))&&Number.isFinite(Number(a.lon)))
    .map(a=>[Number(a.lat),Number(a.lon)]);
  if(!pts.length)return;
  try{
    const bounds=L.latLngBounds(pts);
    worldMap.fitBounds(bounds.pad(0.2),{maxZoom:8,animate:true});
  }catch(_){
    worldMap.setView(pts[0],4);
  }
}
async function loadWorld(fit=true){
  if(!worldMap||!worldMarkers)return;
  const request=++worldLoad;
  worldStatus.textContent="LOADING FLIGHTS…";
  try{
    const rows=await window.SKYHUNT_AIRCRAFT_API.all();
    if(request!==worldLoad)return;
    worldPlanes=rows;
    worldMarkers.clearLayers();
    rows.forEach(a=>addFlightMarker(worldMarkers,a,()=>showAircraftSheet(a)));
    worldCount.textContent="AVIATIONSTACK";
    $("#worldHudCount").textContent=rows.length;
    worldStatus.textContent=rows.length
      ? (rows.length+" FLIGHTS · ZOOMED TO SAMPLE")
      : "NO POSITIONS AVAILABLE";
    $("#worldRadarDot").className="radarDot liveNow";
    if(fit&&rows.length)fitWorldToAircraft(rows);
    setTimeout(()=>worldMap.invalidateSize(),120);
  }catch(e){
    if(request!==worldLoad)return;
    worldStatus.textContent=e.message||"Flight data unavailable";
  }
}
function initWorldMap(){
  if(!worldMarkers){
    // Start wide; loadWorld will fit to actual aircraft in the free sample
    worldMap=L.map("worldRadarFrame").setView([20,20],2);
    addFlightTiles(worldMap);
    worldMarkers=L.layerGroup().addTo(worldMap);
  }
  setTimeout(()=>worldMap.invalidateSize(),100);
  loadWorld(true);
}
function setWorldArea(name,lat,lon,zoom=9){
  initWorldMap();
  worldMap.setView([lat,lon],zoom);
  worldRadarFrame.dataset.area=name;
  // After jumping to an area, reload markers but do not force global fit
  loadWorld(false);
}
function scanWorldRadar(){
  // Jump to a random aircraft from the current sample (more useful on free plan)
  if(worldPlanes&&worldPlanes.length){
    const a=worldPlanes[Math.floor(Math.random()*worldPlanes.length)];
    if(Number.isFinite(Number(a.lat))&&Number.isFinite(Number(a.lon))){
      initWorldMap();
      worldMap.setView([Number(a.lat),Number(a.lon)],6);
      worldStatus.textContent="AREA · "+(a.flight||a.r||a.hex||"AIRCRAFT");
      return;
    }
  }
  const [name,lat,lon]=choose(zones);
  setWorldArea(name,lat,lon,5);
}
function resetWorldRadar(){
  initWorldMap();
  if(worldPlanes&&worldPlanes.length)fitWorldToAircraft(worldPlanes);
  else worldMap.setView([20,20],2);
  worldStatus.textContent=worldPlanes&&worldPlanes.length
    ? (worldPlanes.length+" FLIGHTS · GLOBAL SAMPLE")
    : "LIVE MAP READY";
}
function showAircraftSheet(a){
  selectedWorldAircraft=a;
  $("#sheetCall").textContent=a.flight||a.r||a.hex||"Aircraft";
  $("#sheetType").textContent=a.t||"Aircraft";
  $("#sheetAlt").textContent=a.alt_baro==="ground"?"Ground":a.alt_baro==null?"—":Math.round(a.alt_baro)+" ft";
  $("#sheetSpeed").textContent=a.gs==null?"—":Math.round(a.gs)+" kt";
  $("#sheetReg").textContent=a.r||"—";
  $("#aircraftSheet").classList.add("show");
}
$("#sheetClose")?.addEventListener("click",()=>$("#aircraftSheet").classList.remove("show"));
$("#sheetOpenBtn")?.addEventListener("click",()=>{
  if(!selectedWorldAircraft)return;
  renderAircraft(selectedWorldAircraft,"Global Radar","Aviationstack");
  $("#aircraftSheet").classList.remove("show");showV2View("spin");
});
$("#sheetCaptureBtn")?.addEventListener("click",()=>{
  if(selectedWorldAircraft)window.SKYHUNT_COLLECTION?.capture(selectedWorldAircraft,{zone:"Global Radar",source:"Aviationstack"});
});
$("#worldHudScanBtn")?.addEventListener("click",scanWorldRadar);
$("#worldRecenterBtn")?.addEventListener("click",resetWorldRadar);
$("#worldScanBtn")?.addEventListener("click",scanWorldRadar);
$("#heroWorldBtn")?.addEventListener("click",()=>{showV2View("world");});
$("#heroSpinMode")?.addEventListener("click",()=>$("#spinBtn")?.scrollIntoView({behavior:"smooth",block:"center"}));
function renderPassport(){
  const items=(window.SKYHUNT_COLLECTION && typeof window.SKYHUNT_COLLECTION.get==="function")
    ? window.SKYHUNT_COLLECTION.get()
    : [];
  const types=new Set(items.map(item=>item.type).filter(Boolean));
  const total=items.reduce((sum,item)=>sum+(item.discoveries||1),0);
  const rare=items.filter(item=>item.rarity==="Rare"||item.rarity==="Ultra Rare").length;
  const level=Math.max(1,Math.floor(total/5)+1);
  const titles=["Passenger","Plane Spotter","Cadet","First Officer","Captain","Air Traffic Controller","Aviation Legend"];
  const title=titles[Math.min(titles.length-1,Math.floor((level-1)/2))];
  $("#passportLevel").textContent=`LEVEL ${level}`;
  $("#passportTitle").textContent=title;
  $("#passportCaptures").textContent=total;
  $("#passportTypes").textContent=types.size;
  $("#passportRare").textContent=rare;
  $("#passportProgress").style.width=`${Math.min(100,(total%5)/5*100)}%`;
  const intoLevel=total%5;
  $("#passportNext").textContent=intoLevel===0&&total>0
    ? "5 captures to next level"
    : `${5-intoLevel} captures to next level`;
}

// Upgrade old navigation targets into v2 views.
