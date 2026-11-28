
(() => {
  const isEnglish = document.documentElement.lang.toLowerCase().startsWith('en');
  const menuLabels = isEnglish ? {open:'Open menu', close:'Close menu'} : {open:'Abrir menu', close:'Fechar menu'};
  const menuButton = document.querySelector('.menu-button');
  const mobileNav = document.querySelector('.mobile-nav');
  if (menuButton && mobileNav) {
    mobileNav.id ||= 'mobile-nav';
    menuButton.setAttribute('aria-controls', mobileNav.id);
    const media = matchMedia('(max-width:1100px)');
    const background = [...document.querySelectorAll('main,footer')];
    function setMenu(open, restore=false) {
      mobileNav.classList.toggle('open', open);
      menuButton.setAttribute('aria-expanded', String(open));
      menuButton.setAttribute('aria-label', open ? menuLabels.close : menuLabels.open);
      document.body.style.overflow = open ? 'hidden' : '';
      background.forEach(el => { el.inert = open; });
      if(open) mobileNav.querySelector('a')?.focus({preventScroll:true});
      else if(restore) menuButton.focus({preventScroll:true});
    }
    menuButton.addEventListener('click',()=>setMenu(!mobileNav.classList.contains('open'),true));
    mobileNav.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>setMenu(false)));
    document.addEventListener('keydown',e=>{
      if(!mobileNav.classList.contains('open'))return;
      if(e.key==='Escape'){e.preventDefault();setMenu(false,true)}
      if(e.key==='Tab'){
        const items=[menuButton,...mobileNav.querySelectorAll('a')],first=items[0],last=items[items.length-1];
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
      }
    });
    const resize=()=>{if(!media.matches)setMenu(false)};
    if(media.addEventListener)media.addEventListener('change',resize);else media.addListener(resize);
  }

  function rng(seed) {
    let t = seed >>> 0;
    return () => {
      t += 0x6D2B79F5;
      let x = t;
      x = Math.imul(x ^ x >>> 15, x | 1);
      x ^= x + Math.imul(x ^ x >>> 7, x | 61);
      return ((x ^ x >>> 14) >>> 0) / 4294967296;
    };
  }

  function makeField(el) {
    const seed=Number(el.dataset.seed||1), random=rng(seed*7919+17), mini=el.classList.contains('mini-field');
    const out=[], ink='currentColor', coral='#ff6047', mineral='#79a092', ochre='#c9aa68';
    const f=x=>x.toFixed(1), jitter=n=>(random()-.5)*n;
    const color=i=>i%13===0?coral:i%7===0?ochre:i%4===0?mineral:ink;
    const point=(x,y,r,c=ink,o=.86)=>{
      if(x<14||x>986||y<14||y>636)return;
      out.push('<circle cx="'+f(x)+'" cy="'+f(y)+'" r="'+f(r*(mini?1.55:1))+'" fill="'+c+'" opacity="'+f(o)+'"/>');
    };
    const path=(d,c=ink,w=1.1,o=.56)=>out.push('<path d="'+d+'" fill="none" stroke="'+c+'" stroke-width="'+w+'" opacity="'+o+'" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>');
    const line=(x,y,X,Y,c=ink,w=.9,o=.47)=>path('M'+f(x)+' '+f(y)+' L'+f(X)+' '+f(Y),c,w,o);
    const curve=(a,b,c,d,col=ink,weight=1.1,opacity=.57,dots=9)=>{
      path('M'+a.map(f).join(' ')+' C'+b.map(f).join(' ')+' '+c.map(f).join(' ')+' '+d.map(f).join(' '),col,weight,opacity);
      for(let j=0;j<dots;j++){
        const t=(j+.2+random()*.65)/dots,u=1-t;
        const x=u*u*u*a[0]+3*u*u*t*b[0]+3*u*t*t*c[0]+t*t*t*d[0],y=u*u*u*a[1]+3*u*u*t*b[1]+3*u*t*t*c[1]+t*t*t*d[1];
        point(x+jitter(13),y+jitter(13),2.6+random()*3.5,col,.7+random()*.28);
      }
    };
    // Individual abstract compositions inspired by the original editorial mockups.
    // Decorative vectors, not plots of research data.
    const streams=(n,kind)=>{
      for(let i=0;i<n;i++){
        const k=(i-(n-1)/2)/n,col=color(i);
        if(kind==='home')curve([48+random()*65,390+190*k],[300+440*k,45+440*k],[790-240*k,625-650*k],[920+random()*40,150+380*k],col,i%5===0?1.65:.93,i%5===0?.82:.48,mini?5:12);
        else if(kind==='projects')curve([65+random()*80,135+230*k],[280,120+320*k],[550,590+80*k],[935,415+330*k],col,i%4===0?1.6:1.05,.64,mini?5:10);
        else if(kind==='people')curve([70,535+140*k],[300,440+210*k],[655,230-160*k],[940,70+270*k],col,1.2,.64,10);
      }
    };
    const stems=(n,kind)=>{
      for(let i=0;i<n;i++){
        const t=i/(n-1),x=kind==='publication'?180+640*t:125+745*t,y=kind==='publication'?310+jitter(260):145+345*t+jitter(110),len=85+random()*280,col=color(i);
        line(x,Math.max(35,y-len/2),x,Math.min(615,y+len/2),col,i%4===0?1.5:.85,.63);
        point(x,y,5.7+random()*4,col,.97);
        if(i%2===0)point(x,Math.max(35,y-len/2),3.6,col,.85);
        if(i%3===0)line(x,y,x+Math.min(70,945-x),y+jitter(45),col,.85,.55);
        for(let j=0;j<4;j++)point(x+jitter(kind==='publication'?36:86),y+jitter(210),2.6+random()*3,col,.76);
      }
    };
    switch(seed){
      case 11:
        streams(21,'home');
        curve([90,465],[335,600],[490,60],[925,250],mineral,1.7,.8,25);
        curve([115,145],[530,35],[345,620],[942,470],ink,1.55,.78,24);
        for(let i=0;i<90;i++)point(90+random()*820,325+jitter(500),1.8+random()*2.4,color(i),.55);
        break;
      case 21:
        stems(17,'diagonal');
        for(let i=0;i<52;i++){const t=random();point(135+730*t+jitter(85),110+390*t+jitter(130),2.8+random()*4,color(i),.86);}
        line(100,105,925,550,mineral,1.25,.55);break;
      case 32:
        streams(17,'projects');
        for(let i=0;i<42;i++){const t=random();point(100+820*t,140+350*t+jitter(135),3+random()*3,color(i),.8);}
        break;
      case 73:stems(20,'publication');break;
      case 84:
        streams(12,'people');
        for(let i=0;i<8;i++){const k=i/7;curve([90,100+130*k],[300,240+100*k],[675,470-180*k],[935,530-145*k],color(i+3),1.15,.58,9);}
        for(let i=0;i<23;i++)point(510+jitter(180),310+jitter(165),3+random()*6,color(i),.91);
        break;
      case 95:
        for(let i=0;i<9;i++){const k=i-4;curve([75,550+8*k],[260,510+35*k],[500,75+29*k],[920,100+34*k],color(i),i===4?1.9:.9,.65,10);}
        for(let i=0;i<58;i++){const t=random();point(100+800*t,540-430*t+jitter(180),2.8+random()*4,color(i),.86);}
        break;
      case 106:{
        const nodes=[[180,390],[365,175],[500,325],[685,455],[835,205]];
        nodes.forEach(([x,y],i)=>{point(x,y,9.2,color(i),.98);if(i)line(nodes[i-1][0],nodes[i-1][1],x,y,mineral,1.5,.75);for(let j=0;j<15;j++){const X=x+jitter(205),Y=y+jitter(180);point(X,Y,2.6+random()*4,color(i+j),.83);if(j%4===0)line(x,y,X,Y,ink,.85,.52);}});
        line(180,390,685,455,ink,1.2,.5);line(365,175,835,205,ochre,1.3,.65);break;}
      case 117:
        stems(14,'diagonal');
        for(let i=0;i<8;i++){let y=125+i*50;line(105,y,895,y+70,i%3===0?mineral:ink,.75,.33);}
        break;
      case 128:
        for(let i=0;i<11;i++){const k=i-5;curve([155+10*k,125+22*k],[505,30+24*k],[890+10*k,230+16*k],[590+60*k,585],color(i),i===5?1.75:.95,.6,11);}
        for(let i=0;i<65;i++){let t=random(),a=t*2.55;point(465+Math.cos(a)*300+jitter(95),325+Math.sin(a)*245+jitter(100),2.5+random()*4,color(i),.79);}
        break;
      case 41:for(let i=0;i<5;i++)curve([85,130+65*i],[285,75+75*i],[640,530-68*i],[925,410+25*i],color(i),1.1,.68,7);break;
      case 44:for(let i=0;i<7;i++)curve([80,200+40*i],[360,550-35*i],[690,85+60*i],[925,275+33*i],color(i),1.1,.64,7);break;
      case 47:stems(9,'publication');break;
      case 53:streams(6,'people');break;
      case 59:for(let i=0;i<5;i++)curve([110,500-30*i],[280,460],[550,80+65*i],[910,120+70*i],color(i),1.2,.7,7);break;
      case 67:stems(9,'diagonal');break;
      case 69:{
        const nodes=[[150,330],[320,125],[500,330],[725,160],[865,445]];
        nodes.forEach(([x,y],i)=>{point(x,y,12,color(i),.98);if(i)line(nodes[i-1][0],nodes[i-1][1],x,y,mineral,1.4,.8);for(let j=0;j<6;j++)point(x+jitter(130),y+jitter(130),4+random()*4,color(i+j),.85);});
        line(150,330,865,445,ochre,1.1,.58);line(320,125,725,160,ink,1,.7);break;}
      default:stems(12,'diagonal');
    }
    el.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 650" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false" style="overflow:hidden">'+out.join('')+'</svg>';
  }

  document.querySelectorAll('.field[data-seed]').forEach(makeField);

  const pubRows = [...document.querySelectorAll('[data-pub-row]')];
  const typeFilters = [...document.querySelectorAll('[data-pub-filter-type]')];
  const projectFilters = [...document.querySelectorAll('[data-pub-filter-project]')];
  const projectTags = [...document.querySelectorAll('[data-pub-project]')];
  const pubStatus = document.querySelector('.pub-filter-status');

  if (pubRows.length) {
    let activeType = 'all';
    let activeProject = 'all';

    const setPressed = (buttons, activeButton) => {
      buttons.forEach(button => {
        const isActive = button === activeButton;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
    };

    const applyPublicationFilters = () => {
      let visible = 0;
      pubRows.forEach(row => {
        const rowProjects = (row.dataset.projects || '').split(/\s+/).filter(Boolean);
        const typeMatch = activeType === 'all' || row.dataset.type === activeType;
        const projectMatch = activeProject === 'all' || rowProjects.includes(activeProject);
        const show = typeMatch && projectMatch;
        row.hidden = !show;
        row.classList.toggle('is-hidden', !show);
        row.style.display = show ? '' : 'none';
        if (show) visible += 1;
      });
      if (pubStatus) {
        pubStatus.textContent = isEnglish ? (visible === 1 ? '1 publication' : visible + ' publications') : (visible === 1 ? '1 publicação' : visible + ' publicações');
      }
    };

    typeFilters.forEach(button => button.addEventListener('click', () => {
      activeType = button.dataset.pubFilterType || 'all';
      setPressed(typeFilters, button);
      applyPublicationFilters();
    }));

    projectFilters.forEach(button => button.addEventListener('click', () => {
      activeProject = button.dataset.pubFilterProject || 'all';
      setPressed(projectFilters, button);
      applyPublicationFilters();
    }));

    projectTags.forEach(tag => tag.addEventListener('click', () => {
      activeProject = tag.dataset.pubProject || 'all';
      const matchingFilter = projectFilters.find(button => button.dataset.pubFilterProject === activeProject);
      if (matchingFilter) setPressed(projectFilters, matchingFilter);
      applyPublicationFilters();
      document.querySelector('.pub-filter-set')?.scrollIntoView({behavior:'smooth', block:'start'});
    }));

    applyPublicationFilters();
  }

  const resourceFilters = document.querySelectorAll('[data-resource-filter]');
  const resourceRows = document.querySelectorAll('[data-resource-row]');
  if (resourceFilters.length && resourceRows.length) {
    resourceFilters.forEach(btn => btn.addEventListener('click', () => {
      resourceFilters.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const key = btn.dataset.resourceFilter;
      resourceRows.forEach(row => {
        row.hidden = key !== 'all' && row.dataset.resourceType !== key;
      });
    }));
  }
})();
