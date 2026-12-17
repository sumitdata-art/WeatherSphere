const $ = s => document.querySelector(s)
const put = (s,v) => $(s).textContent=v
const api = async url => {
  const res=await fetch(url,{signal:AbortSignal.timeout(15000)})
  if(!res.ok) throw Error('Service unavailable. Please retry.')
  return res.json()
}
const forecast='https://api.open-meteo.com/v1/forecast?'
const metrics='temperature_2m,relative_humidity_2m,precipitation_probability,wind_speed_10m'
const world=['London','Tokyo','Dubai','New York']
let data,place,serial=0,foreign=[],fahrenheit=false
let saved=[],recent=[]
try { [saved,recent]=JSON.parse(localStorage.weatherPlaces || '[[],[]]') } catch {}
const temp=v=>Math.round(fahrenheit?v*1.8+32:v)+'°'+(fahrenheit?'F':'C')
const condition=c=>c===0?'Clear':c<4?'Clouds':c<50?'Fog':c<58?'Drizzle':c<70?'Rain':c<80?'Snow':c<83?'Showers':c<90?'Snow showers':'Thunderstorms'
function button(parent,label,action){
  const el=document.createElement('button')
  el.textContent=label
  el.onclick=action
  $(parent).append(el)
}
function shortcuts(){
  put('#places','')
  for(const name of new Set([...saved,...recent])){
    button('#places',(saved.includes(name)?'★ ':'')+name,()=>load(name))
  }
  put('#save',saved.includes(place)?'★ Unpin':'☆ Pin')
  try { localStorage.weatherPlaces=JSON.stringify([saved,recent]) } catch {}
}
function displayWorld(){
  put('#world','')
  world.forEach((city,i)=>button('#world',city+(foreign[i]?' '+temp(foreign[i].current.temperature_2m):''),()=>load(city)))
}
function clock(){
  if(data) put('time',new Date().toLocaleString('en-GB',{timeZone:data.timezone,weekday:'long',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}))
}
function tiles(id,obj){
  $(id).innerHTML=Object.entries(obj).map(([key,value])=>'<div><small>'+key+'</small><b>'+value+'</b></div>').join('')
}
function chart(){
  const h=data.hourly,key=$('select').value
  const start=Math.max(0,h.time.findIndex(t=>t>=data.current.time))
  const values=h[key].slice(start,start+24)
  const min=Math.min(...values),range=Math.max(...values)-min||1
  $('#hours').innerHTML=values.map((v,i)=>{
    const label=key.startsWith('temp')?temp(v):Math.round(v)+(key.startsWith('wind')?' km/h':key==='surface_pressure'?' hPa':'%')
    const height=Math.round(75*(v-min)/range)
    return '<div><b>'+label+'</b><i style="height:'+(height+12)+'px;margin-top:'+(83-height)+'px"></i>'+h.time[start+i].slice(11)+'<small>'+condition(h.weather_code[start+i])+'</small></div>'
  }).join('')
}
function render(){
  const {current:c,daily:d}=data
  clock()
  $('#sky').classList.toggle('dark',!c.is_day)
  put('#temp',temp(c.temperature_2m))
  put('#summary',(c.weather_code>=95?'⛈ ':c.weather_code>=51?'🌧 ':c.weather_code?'☁ ':c.is_day?'☀ ':'☾ ')+condition(c.weather_code)+' · Feels like '+temp(c.apparent_temperature))
  put('#tip',d.precipitation_probability_max[0]>=50?'Pack an umbrella today.':c.temperature_2m>=32?'A warm day ahead. Keep water handy.':'Check the hourly outlook before heading out.')
  tiles('#details',{
    Humidity:c.relative_humidity_2m+'%',Wind:c.wind_speed_10m+' km/h',
    Direction:c.wind_direction_10m+'°',Pressure:Math.round(c.surface_pressure)+' hPa',
    Clouds:c.cloud_cover+'%',Precipitation:c.precipitation+' mm',
    Visibility:(c.visibility/1000).toFixed(1)+' km','UV index':c.uv_index,
    'Dew point':temp(c.dew_point_2m),Sunrise:d.sunrise[0]?.slice(11)||'—',Sunset:d.sunset[0]?.slice(11)||'—'
  })
  $('#week').innerHTML=d.time.map((day,i)=>'<div class="row"><b>'+(i?new Date(day+'T12:00').toLocaleDateString('en',{weekday:'short'}):'Today')+'</b><span>'+condition(d.weather_code[i])+' · '+d.precipitation_probability_max[i]+'%</span><b>'+temp(d.temperature_2m_max[i])+' / '+temp(d.temperature_2m_min[i])+'</b></div>').join('')
  plan(c,d)
  chart()
  drawPlots()
  if(marker)marker.getPopup().getContent().textContent=$('h1').textContent+' · '+$('#temp').textContent
  displayWorld()
}
async function load(name,coords){
  const id=++serial
  attempt=[name,coords]
  $('#retry').hidden=true
  $('progress').hidden=false
  put('p[role]','Finding weather…')
  try{
    if(!navigator.onLine)throw Error('Offline. Reconnect to update weather.')
    const loc=coords || (await api('https://geocoding-api.open-meteo.com/v1/search?count=1&name='+encodeURIComponent(name))).results?.[0]
    if(!loc) throw Error('City not found. Try another spelling.')
    const x=loc.longitude,y=loc.latitude
    const query='latitude='+y+'&longitude='+x+'&timezone=auto'
    const result=await api(forecast+query+'&current='+metrics+',weather_code,apparent_temperature,is_day,wind_direction_10m,surface_pressure,cloud_cover,precipitation,visibility,uv_index,dew_point_2m&hourly='+metrics+',surface_pressure,weather_code&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max,sunrise,sunset')
    if(id!==serial)return
    latest=[name,coords]
    data=result
    place=loc.name
    put('h1',coords?'My location':place+', '+loc.country_code)
    $('#save').hidden=!!coords
    if(!coords) recent=[place,...recent.filter(v=>v!==place)].slice(0,4)
    shortcuts()
    $('main').hidden=false
    render()
    $('progress').hidden=true
    if(window.scrollY>250)$('#sky').scrollIntoView()
    put('p[role]','')
    locateMap(y,x)
    put('#air','Loading…')
    try{
      const a=(await api('https://air-quality-api.open-meteo.com/v1/air-quality?'+query+'&current=us_aqi,pm2_5,pm10,carbon_monoxide,nitrogen_dioxide')).current
      if(id!==serial)return
      const q=a.us_aqi
      if(q==null) throw Error()
      tiles('#air',{'US AQI':q+' · '+['Good','Moderate','Sensitive groups at risk','Unhealthy','Very unhealthy','Hazardous'][[50,100,150,200,300,Infinity].findIndex(limit=>q<=limit)],'PM2.5':a.pm2_5+' µg/m³',PM10:a.pm10+' µg/m³',CO:a.carbon_monoxide+' µg/m³','NO₂':a.nitrogen_dioxide+' µg/m³'})
    }catch{if(id===serial)put('#air','Air data unavailable.')}
  }catch(e){if(id===serial){put('p[role]',e.message);$('progress').hidden=true;$('#retry').hidden=false}}
}
$('form').onsubmit=e=>{e.preventDefault();load($('input').value.trim())}
$('#locate').onclick=()=>navigator.geolocation.getCurrentPosition(p=>load('',p.coords),()=>put('p[role]','Location unavailable. Search by city instead.'),{timeout:10000})
$('#save').onclick=()=>{
  saved=saved.includes(place)?saved.filter(v=>v!==place):[place,...saved]
  shortcuts()
}
let map,marker,latest,attempt
const plots=[]
function drawPlots(){
  if(!window.Chart){$('#analytics').style.display='none';return}
  const h=data.hourly
  const start=Math.max(0,h.time.findIndex(t=>t>=data.current.time))
  const labels=h.time.slice(start,start+24).map(t=>t.slice(11))
  const ink=document.body.classList.contains('night')?'#bed5e7':'#476275'
  const series=[
    ['temperature_2m',fahrenheit?'°F':'°C','#ef8750'],
    ['relative_humidity_2m','%','#319ce1'],
    ['wind_speed_10m','km/h','#16b49d'],
    ['surface_pressure','hPa','#9977ed']
  ]
  series.forEach(([key,unit,color],i)=>{
    const values=h[key].slice(start,start+24).map(v=>i===0&&fahrenheit?+(v*1.8+32).toFixed(1):v)
    plots[i]?.destroy()
    plots[i]=new Chart($('#plot'+i),{
      type:'line',data:{labels,datasets:[{label:unit,data:values,borderColor:color,backgroundColor:color+'22',fill:true,tension:.3,pointRadius:2}]},
      options:{animation:false,maintainAspectRatio:false,interaction:{intersect:false,mode:'index'},
        plugins:{legend:{display:false}},scales:{
          x:{grid:{display:false},ticks:{color:ink,maxTicksLimit:5,maxRotation:0}},
          y:{grid:{color:ink+'20'},ticks:{color:ink,maxTicksLimit:5,callback:v=>v+' '+unit}}
        }}
    })
  })
}
function locateMap(y,x){
  if(!window.L){
    $('#map').innerHTML='<iframe title="Location map"></iframe>'
    $('iframe').src='https://www.openstreetmap.org/export/embed.html?bbox='+[x-.12,y-.08,x+.12,y+.08].join(',')+'&marker='+y+','+x
    return
  }
  if(!map){
    map=L.map('map',{scrollWheelZoom:false})
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(map)
    marker=L.marker([y,x]).addTo(map)
  }
  map.setView([y,x],11)
  const label=document.createElement('b')
  label.textContent=$('h1').textContent+' · '+$('#temp').textContent
  marker.setLatLng([y,x]).bindPopup(label).openPopup()
}
function plan(c,d){
  $('#sky').dataset.sky=c.weather_code>=51?'wet':c.weather_code?'cloud':'sun'
  const tips=['Today’s range is '+temp(d.temperature_2m_min[0])+' to '+temp(d.temperature_2m_max[0])+'.']
  if(d.temperature_2m_max[0]>=32)tips.push('Carry water and plan walks for cooler hours.')
  if(c.uv_index>=3)tips.push('Choose shade and bring sun protection.')
  if(c.wind_speed_10m>30)tips.push('Strong wind now. Secure loose outdoor items.')
  if(d.precipitation_probability_max[0]>=50)tips.push('Keep rain gear handy.')
  const h=data.hourly
  const slot=h.time.findIndex((t,i)=>t>=c.time&&t.slice(0,10)===d.time[0]&&t<d.sunset[0]&&t>d.sunrise[0]&&h.precipitation_probability[i]<25&&h.temperature_2m[i]<30&&h.wind_speed_10m[i]<25)
  if(slot>=0)tips.push('A milder, low-rain hour for a walk is '+h.time[slot].slice(11)+'.')
  $('#insights div').replaceChildren(...tips.map(t=>{const p=document.createElement('p');p.textContent=t;return p}))
}
function preference(){
  put('#theme',document.body.classList.contains('night')?'☀ Light':'☾ Dark')
  put('#units',fahrenheit?'°F → °C':'°C → °F')
  try{localStorage.weatherTheme=document.body.className;localStorage.weatherUnit=fahrenheit?'F':'C'}catch{}
  if(data)render()
}
try{
  document.body.classList.toggle('night',localStorage.weatherTheme==='night')
  fahrenheit=localStorage.weatherUnit==='F'
}catch{}
preference()
$('#theme').onclick=()=>{document.body.classList.toggle('night');preference()}
$('#units').onclick=()=>{fahrenheit=!fahrenheit;preference()}
$('#retry').onclick=()=>load(...attempt)
$('#refresh').onclick=()=>{load(...(latest||attempt));loadWorld()}
function connection(){
  put('#network',navigator.onLine?'● Online':'○ Offline')
  if(navigator.onLine&&attempt&&!$('#retry').hidden)load(...attempt)
}
window.addEventListener('online',connection)
window.addEventListener('offline',connection)
connection()
const Speech=window.SpeechRecognition||window.webkitSpeechRecognition
$('#voice').onclick=()=>{
  if(!Speech){put('p[role]','Voice search is unavailable in this browser. Type a city instead.');return}
  const mic=new Speech()
  mic.lang='en-IN'
  mic.onstart=()=>{put('#voice','Listening…');$('#voice').disabled=true}
  mic.onend=()=>{put('#voice','Voice search');$('#voice').disabled=false}
  mic.onerror=()=>put('p[role]','Voice search failed. Check microphone permission or type a city.')
  mic.onresult=e=>{
    const city=e.results[0][0].transcript.replace(/[.?!]+$/,'').trim()
    $('input').value=city
    load(city)
  }
  mic.start()
}
$('select').onchange=chart
setInterval(clock,15000)
load(recent[0]||'New Delhi')
function loadWorld(){return api(forecast+'latitude=51.51,35.68,25.2,40.71&longitude=-0.13,139.69,55.27,-74&current=temperature_2m').then(r=>{foreign=r;displayWorld()}).catch(displayWorld)}
loadWorld()
