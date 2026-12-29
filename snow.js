const c=document.createElement("canvas");c.id="snow";document.body.prepend(c);const x=c.getContext("2d");let f=[];
function size(){c.width=innerWidth;c.height=innerHeight;f=Array.from({length:Math.min(120,innerWidth/8)},()=>({x:Math.random()*c.width,y:Math.random()*c.height,r:Math.random()*2.5+.8,s:Math.random()*.6+.3,d:Math.random()*2}))}
size();addEventListener("resize",size);
(function loop(){x.clearRect(0,0,c.width,c.height);x.fillStyle="#ffffffcc";for(const p of f){p.y+=p.s;p.x+=Math.sin((p.y+p.d*100)/40)*.4;if(p.y>c.height){p.y=-5;p.x=Math.random()*c.width}x.beginPath();x.arc(p.x,p.y,p.r,0,7);x.fill()}requestAnimationFrame(loop)})();
