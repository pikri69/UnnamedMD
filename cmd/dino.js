export default {
    name: 'dino',
    aliases: ['dinogame', 'runner', 'd'],
    category: 'game',
    desc: 'Mainkan mini game Dino Runner interaktif',
    async execute({ sock, m, args, AIRich }) {
        if (!AIRich) return m.reply('Fitur AIRich belum diinisialisasi pada bot.');

        const htmlPayload = `<style>*{-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}</style>
<body style="margin:0;background:transparent;font-family:Courier,monospace,sans-serif;touch-action:manipulation;cursor:pointer">
<div style="width:100%;max-width:620px;margin:auto;padding:12px;box-sizing:border-box">
<div id="card" style="background:#f7f7f7;border-radius:12px;padding:12px;box-shadow:0 4px 16px rgba(0,0,0,.2);transition:background .5s ease">
<canvas id="game" width="560" height="180" style="width:100%;height:auto;display:block"></canvas>
</div></div>
<script>
const c=document.getElementById('game'),x=c.getContext('2d'),cardEl=document.getElementById('card');
const GY=150;
let d,o,clouds,grounds,score,best=0,speed,gameOver,last,runT,spawnTimer;

function loadBest(){
let vals=[];
try{let v=localStorage.getItem('dino_best');if(v)vals.push(parseInt(v,10))}catch(e){}
try{let v=sessionStorage.getItem('dino_best');if(v)vals.push(parseInt(v,10))}catch(e){}
try{let m=document.cookie.match(/(?:^|;\\s*)dino_best=(\\d+)/);if(m)vals.push(parseInt(m[1],10))}catch(e){}
return vals.length?Math.max(...vals.filter(v=>!isNaN(v))):0
}

function saveBest(v){
let val=String(Math.floor(v));
try{localStorage.setItem('dino_best',val)}catch(e){}
try{sessionStorage.setItem('dino_best',val)}catch(e){}
try{document.cookie='dino_best='+val+';max-age=31536000;path=/'}catch(e){}
}

best=loadBest();

function reset(){
d={x:40,y:GY-36,w:34,h:36,vy:0,jumping:false};
o=[];
clouds=[{x:160,y:30,w:46,s:.3},{x:380,y:45,w:52,s:.25},{x:540,y:25,w:38,s:.35}];
grounds=[];
for(let i=0;i<20;i++)grounds.push({x:Math.random()*c.width,w:2+Math.random()*8});
score=0;speed=5.5;gameOver=false;last=0;runT=0;spawnTimer=50;
}

function jumpDino(){
if(gameOver){reset();return}
if(!d.jumping){d.jumping=true;d.vy=-11.8}
}

function spawnObstacle(){
let h=26+Math.random()*12;
let w=16+Math.random()*6;
let r=Math.random();
if(r<.5){
o.push({x:c.width+10,y:GY-h,w:w,h:h});
}else if(r<.85){
o.push({x:c.width+10,y:GY-h,w:w,h:h});
o.push({x:c.width+10+w+5,y:GY-h,w:w*0.85,h:h*0.9});
}else{
o.push({x:c.width+10,y:GY-h,w:w,h:h});
o.push({x:c.width+10+w+4,y:GY-h,w:w*0.8,h:h});
o.push({x:c.width+10+w*1.8+8,y:GY-h,w:w*0.7,h:h*0.85});
}
}

function hit(a,b){
return a.x+5<b.x+b.w&&a.x+a.w-5>b.x&&a.y+5<b.y+b.h&&a.y+a.h>b.y
}

function getColor(){
let isNight=Math.floor(score/700)%2===1;
return{
main:isNight?'#e8eaed':'#535353',
bg:isNight?'#202124':'#f7f7f7',
cloud:isNight?'#444444':'#c4c4c4'
}
}

function drawDino(col){
x.fillStyle=col;
let legFrame=d.jumping?0:Math.floor(runT/6)%2;

x.fillRect(d.x+14,d.y,18,10);
x.fillRect(d.x+14,d.y+10,20,5);
let eyeBg=cardEl.style.background||'#f7f7f7';
x.fillStyle=eyeBg;
x.fillRect(d.x+18,d.y+3,3,3);
x.fillStyle=col;

x.fillRect(d.x+6,d.y+12,16,14);
x.fillRect(d.x,d.y+16,8,6);

x.fillRect(d.x+20,d.y+17,4,3);

if(d.jumping){
x.fillRect(d.x+8,d.y+26,4,10);
x.fillRect(d.x+16,d.y+26,4,10);
}else if(legFrame===0){
x.fillRect(d.x+8,d.y+26,4,10);
x.fillRect(d.x+16,d.y+26,4,5);
}else{
x.fillRect(d.x+8,d.y+26,4,5);
x.fillRect(d.x+16,d.y+26,4,10);
}
}

function drawCactus(q,col){
x.fillStyle=col;
x.fillRect(q.x+q.w*0.35,q.y,q.w*0.3,q.h);
x.fillRect(q.x,q.y+q.h*0.3,q.w*0.35,q.h*0.15);
x.fillRect(q.x,q.y+q.h*0.12,q.w*0.15,q.h*0.25);
x.fillRect(q.x+q.w*0.65,q.y+q.h*0.4,q.w*0.35,q.h*0.15);
x.fillRect(q.x+q.w*0.85,q.y+q.h*0.22,q.w*0.15,q.h*0.25);
}

function drawClouds(col){
x.fillStyle=col;
clouds.forEach(q=>{
x.fillRect(q.x,q.y,q.w,5);
x.fillRect(q.x+8,q.y-4,q.w*0.5,8);
});
}

function drawGround(col){
x.fillStyle=col;
x.fillRect(0,GY,c.width,2);
grounds.forEach(g=>{
x.fillRect(g.x,GY+4,g.w,1);
});
}

function drawScore(col){
x.fillStyle=col;
x.font='bold 14px "Courier New", monospace';
x.textAlign='right';
let currentStr=String(Math.floor(score)).padStart(5,'0');
let bestStr='HI '+String(Math.floor(best)).padStart(5,'0');
x.fillText(bestStr+'  '+currentStr,c.width-10,22);
x.textAlign='left';
}

function draw(){
let theme=getColor();
cardEl.style.background=theme.bg;
x.clearRect(0,0,c.width,c.height);

drawClouds(theme.cloud);
drawGround(theme.main);
drawDino(theme.main);
o.forEach(q=>drawCactus(q,theme.main));
drawScore(theme.main);

if(gameOver){
x.fillStyle=theme.main;
x.font='bold 20px "Courier New", monospace';
x.textAlign='center';
x.fillText('G A M E  O V E R',c.width/2,75);
x.font='12px "Courier New", monospace';
x.fillText('Tap / Spasi untuk main lagi',c.width/2,100);
x.textAlign='left';
}
}

function loop(t){
if(!last)last=t;
let dt=Math.min((t-last)/16.67,2);
last=t;

if(!gameOver){
runT+=1;
d.y+=d.vy*dt;
d.vy+=0.7*dt;

if(d.y>=GY-36){
d.y=GY-36;
d.vy=0;
d.jumping=false;
}

spawnTimer-=dt;
if(spawnTimer<=0){
spawnObstacle();
spawnTimer=Math.max(38,70-speed*2.2)+Math.random()*35;
}

o.forEach(q=>q.x-=speed*dt);
o=o.filter(q=>q.x>-50);

clouds.forEach(q=>{
q.x-=q.s*dt;
if(q.x<-60)q.x=c.width+Math.random()*80;
});

grounds.forEach(g=>{
g.x-=speed*dt;
if(g.x<-10)g.x=c.width+Math.random()*20;
});

speed=Math.min(12,speed+0.0015*dt);
score+=dt*0.15;
if(score>best){
best=score;
saveBest(best);
}

for(const q of o){
if(hit(d,q)){
gameOver=true;
saveBest(best);
}
}
}

draw();
requestAnimationFrame(loop);
}

document.addEventListener('pointerdown',e=>{e.preventDefault();jumpDino()});
document.addEventListener('keydown',e=>{if(e.code==='Space'||e.code==='ArrowUp'){e.preventDefault();jumpDino()}});
reset();
requestAnimationFrame(loop);
</script></body>`;

        const item = {
            __typename: 'GenAIaeacdsnwHtmlPrimitive',
            payload: htmlPayload,
            trusted_sources: ['fiqri.rf.gd']
        };

        const airich = m.airich || new AIRich(sock);
        await airich
            .addSection(AIRich.newLayout('Single', item))
            .send(m.chat);
    }
};
