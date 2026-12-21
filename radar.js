/* SKYHUNT — resilient embedded live radar */
const worldView=$("#worldView"), homeView=$("#homeView"), nearbyView=$("#nearbyView"), collectionView=$("#collectionView"), passportView=$("#passportView"), newsView=$("#newsView");
const bottomBtns=[...document.querySelectorAll(".bottomNav button[data-view]")];
const worldStatus=$("#worldStatus"), worldCount=$("#worldCount");
const worldRadarFrame=$("#worldRadarFrame");
let worldMap=null;
let worldPlanes=[];
let selectedWorldAircraft=null;

function showV2View(name){
  if(name!=="spin")pauseTracking();
  [homeView,worldView,nearbyView,collectionView,passportView,newsView].forEach(view=>view&&view.classList.remove("activeView"));
  const target={spin:homeView,world:worldView,nearby:nearbyView,collection:collectionView,passport:passportView,news:newsView}[name]||homeView;
  target.classList.add("activeView");
  bottomBtns.forEach(button=>button.classList.toggle("active",button.dataset.view===name));
  if(name==="world")initWorldMap();
  if(name==="news")window.SKYHUNT_NEWS?.activate();
  if(name==="nearby")initNearbyMap();
  if(name==="hangar")renderHangarV2();
  if(name==="passport")renderPassport();
  window.scrollTo({top:0,behavior:"smooth"});
}
bottomBtns.forEach(button=>button.addEventListener("click",()=>showV2View(button.dataset.view)));


let worldMarkers=null, worldLoad=0, worldNextPage=1, worldLoadedAt=0, worldBusy=false;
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
async function loadWorld(page=0){
  if(!worldMap||!worldMarkers||worldBusy)return;
  if(page>0 && Date.now()-worldLoadedAt>=120000)page=0;
  worldBusy=true;
  const loadBtn=$("#worldLoadBtn"), moreBtn=$("#worldMoreBtn");
  loadBtn.disabled=true;moreBtn.disabled=true;
  const request=++worldLoad;
  worldStatus.textContent="LOADING FLIGHTS…";
  try{
    const data=await window.SKYHUNT_AIRCRAFT_API.page(page);
    const rows=window.SKYHUNT_AIRCRAFT_API.cachedRows();
    if(request!==worldLoad)return;
    if(page===0)worldLoadedAt=Date.now();
    worldNextPage=page+1;
    moreBtn.hidden=!data.hasMore;
    loadBtn.textContent="Refresh flights";
    worldPlanes=rows;
    worldMarkers.clearLayers();
    rows.forEach(a=>addFlightMarker(worldMarkers,a,()=>showAircraftSheet(a)));
    worldCount.textContent="AVIATIONSTACK";
    $("#worldHudCount").textContent=rows.length;
    worldStatus.textContent=rows.length?"FLIGHTS LOADED":"NO POSITIONS AVAILABLE";
    $("#worldRadarDot").className="radarDot liveNow";
  }catch(e){
    if(request!==worldLoad)return;
    worldStatus.textContent=e.message||"Flight data unavailable";
  }finally{
    worldBusy=false;loadBtn.disabled=false;moreBtn.disabled=false;
  }
}
function initWorldMap(){
  if(!worldMarkers){
    worldMap=L.map("worldRadarFrame").setView([51.47,-0.4543],9);
    addFlightTiles(worldMap);
    worldMarkers=L.layerGroup().addTo(worldMap);
  }
  setTimeout(()=>worldMap.invalidateSize(),100);
}
function setWorldArea(name,lat,lon,zoom=9){
  initWorldMap();
  worldMap.setView([lat,lon],zoom);
  worldRadarFrame.dataset.area=name;
}
function scanWorldRadar(){
  const [name,lat,lon]=choose(zones);
  setWorldArea(name,lat,lon,9);
}
function resetWorldRadar(){setWorldArea("London",51.47,-0.4543,9)}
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
$("#worldLoadBtn")?.addEventListener("click",()=>loadWorld(0));
$("#worldMoreBtn")?.addEventListener("click",()=>loadWorld(worldNextPage));
$("#heroWorldBtn")?.addEventListener("click",()=>{showV2View("world");resetWorldRadar()});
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

$("#heroDiscoverBtn")?.addEventListener("click",findRealAircraft);
$("#heroCollectionBtn")?.addEventListener("click",()=>showV2View("collection"));
