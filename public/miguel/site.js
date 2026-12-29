
(() => {
  // Archive pages use the same numbered academic menu and unnumbered personal group.
  // Resolve from this shared script so nested pages and GitHub Pages project paths work.
  const root = new URL('./', document.currentScript.src);
  const localPath = location.pathname.slice(root.pathname.length);
  // This safe optional overlay is outside the generated Cinema HTML.
  // Other archive routes and filters must never request the recent feed.
  if (/^cinema\/(?:index\.html)?$/.test(localPath) && !new URLSearchParams(location.search).has('view')) {
    const container = document.getElementById('recent');
    if (container && typeof recent !== 'undefined' && Array.isArray(recent)) {
      const lang = new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'pt';
      import(new URL('cinema/recent-edge.mjs', root).href)
        .then(({mountRecentlyWatched}) => mountRecentlyWatched(container, recent, lang))
        .catch(() => {}); // Existing archive remains usable without the live route.
    }
  }
  const archive = location.pathname.startsWith(root.pathname) && /^(cinema|listening|reading|visiting)\//.test(localPath);
  if (archive) {
    const en = document.documentElement.lang.toLowerCase().startsWith('en') || new URLSearchParams(location.search).get('lang') === 'en';
    const header = document.querySelector('.site-header .header-inner');
    if (header) {
      header.classList.add('archive-header');
      header.querySelectorAll('nav:not(.nav), .visit-back').forEach(el => el.classList.add('archive-local-nav'));
      let button = header.querySelector('.menu-button');
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'menu-button';
        button.append(document.createElement('span'), document.createElement('span'));
        header.append(button);
      }
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-label', en ? 'Open menu' : 'Abrir menu');
      let nav = document.querySelector('.mobile-nav');
      if (!nav) {
        nav = document.createElement('nav');
        nav.className = 'mobile-nav';
        header.closest('.site-header').after(nav);
      }
      nav.id = 'mobile-nav';
      nav.setAttribute('aria-label', en ? 'Mobile navigation' : 'Navegação móvel');
      nav.replaceChildren();
      const link = (path, pt, english, number) => {
        const a = document.createElement('a');
        a.href = new URL(path, root).href;
        if (number) {
          const span = document.createElement('span');
          span.textContent = number;
          a.append(span);
        }
        a.append(document.createTextNode(en ? english : pt));
        return a;
      };
      const academic = [
        ['research.html','Pesquisa','Research'], ['projects.html','Projetos','Projects'],
        ['publications.html','Publicações','Publications'], ['people.html','Pessoas','People'],
        ['teaching.html','Ensino','Teaching'], ['service.html','Atuação','Service'],
        ['resources.html','Recursos','Resources'], ['about.html','Sobre','About']
      ];
      academic.forEach(([path,pt,english],i) => nav.append(link((en ? 'en/' : '') + path, pt, english, String(i+1).padStart(2,'0'))));
      const group = document.createElement('div');
      group.className = 'mobile-personal';
      const personal = link(en ? 'en/personal.html' : 'personal.html','Pessoal','Personal');
      personal.className = 'mobile-personal-title';
      const links = document.createElement('div');
      links.className = 'mobile-personal-links';
      [['cinema/','Vendo','Watching','?lang=en'],['listening/','Ouvindo','Listening','?lang=en'],['reading/','Lendo','Reading','en/'],['visiting/','Visitando','Visiting','en/']].forEach(([path,pt,english,suffix]) => links.append(link(path + (en ? suffix : ''),pt,english)));
      group.append(personal,links);
      nav.append(group);
    }
  }
  const isEnglish = document.documentElement.lang.toLowerCase().startsWith('en') || (archive && new URLSearchParams(location.search).get('lang') === 'en');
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
  // Synthetic, deterministic editorial data motifs; not research results.
  const seed=Number(el.dataset.seed||1), random=rng(seed*7919+17);
  const mini=el.classList.contains('mini-field')||el.classList.contains('archive-entry-field');
  const out=[],ink='currentColor',coral='#ff6047',mineral='#79a092',ochre='#c9aa68';
  const f=x=>Number(x.toFixed(2)),jitter=n=>(random()-.5)*n;
  const normal=()=> (random()+random()+random()+random()-2)*1.75;
  const color=i=>i%19===0?coral:i%9===0?ochre:i%3===0?mineral:ink;
  const point=(x,y,r=3,c=ink,o=.62)=>out.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(r*(mini?1.45:1))}" fill="${c}" opacity="${f(o)}"/>`);
  const path=(d,c=ink,w=1.2,o=.65,fill='none')=>out.push(`<path d="${d}" fill="${fill}" stroke="${c}" stroke-width="${w}" opacity="${f(o)}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`);
  const line=(x,y,X,Y,c=ink,w=.9,o=.45)=>path(`M${f(x)} ${f(y)}L${f(X)} ${f(Y)}`,c,w,o);
  const rect=(x,y,w,h,c=ink,o=.4)=>out.push(`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${c}" opacity="${f(o)}"/>`);
  const trace=(fn,c=ink,w=1.2,o=.65,n=64)=>{const pts=Array.from({length:n+1},(_,i)=>{const x=-130+i*1260/n;return [x,fn(x/1000,i)]});path(pts.map(([x,y],i)=>(i?'L':'M')+f(x)+' '+f(y)).join(' '),c,w,o);return pts;};
  const scatter=(n,fn,spread=75)=>{for(let i=0;i<n;i++){const x=-100+random()*1220;point(x,fn(x/1000)+normal()*spread,1.5+random()*3.6,color(i),.22+random()*.64);}};
  const band=(fn,spread,c=mineral,o=.15)=>{const xs=Array.from({length:55},(_,i)=>-130+1260*i/54);const top=xs.map(x=>`${f(x)} ${f(fn(x/1000)-spread(x/1000))}`),bottom=xs.slice().reverse().map(x=>`${f(x)} ${f(fn(x/1000)+spread(x/1000))}`);path('M'+top.join('L')+'L'+bottom.join('L')+'Z','none',0,o,c);};
  const interval=(x,y,e,c=ink,i=0)=>{line(x,y-e,x,y+e,c,1,.58);line(x-7,y-e,x+7,y-e,c,.85,.48);line(x-7,y+e,x+7,y+e,c,.85,.48);point(x,y,i%5===0?6:3.8,c,.91);};
  const matrix=(rows=13,cols=46,kind=0)=>{for(let r=0;r<rows;r++)for(let j=0;j<cols;j++){const x=-70+j*1160/cols,y=80+r*480/rows,v=.5+.3*Math.sin(j*.43+r*.83)+.2*Math.cos(j*.16-r*1.3);if(random()>v*.65+.12)continue;rect(x+jitter(5),y+jitter(3),3+random()*(kind?19:12),2+random()*6,color(r*cols+j),.19+v*.53);}};
  const sequence=(rows=9,kind=0)=>{for(let i=0;i<rows;i++){let x=-140+jitter(90),y=95+i*460/rows;while(x<1130){let len=20+random()*135,c=color(i+Math.floor(x/45));rect(x,y+jitter(5),len,kind?3+random()*14:2+random()*5,c,.27+random()*.4);if(random()>.55){line(x,y-9,x,y+12,c,.8,.44);point(x,y,3.3,c,.83);}x+=len+10+random()*40;}}};
  const clusters=(n=170,network=false)=>{const centers=[[80,420],[330,195],[570,410],[800,245],[1030,390]];centers.forEach(([x,y],i)=>{if(network&&i)path(`M${centers[i-1][0]} ${centers[i-1][1]}Q${x-120} ${y-130} ${x} ${y}`,mineral,1.4,.57);for(let j=0;j<n/centers.length;j++){const X=x+normal()*106,Y=y+normal()*85;point(X,Y,1.7+random()*4,color(i*27+j),.25+random()*.58);if(network&&j%9===0)line(x,y,X,Y,color(i+j),.8,.32);}point(x,y,7,i===2?coral:mineral,.85);});};
  const density=()=>{for(let i=0;i<6;i++){const center=.15+i*.15,width=.105+random()*.11,h=120+random()*180;trace(t=>530-h*Math.exp(-((t-center)**2)/(2*width**2))+i*9,color(i+1),i===2?1.7:1.1,.56);}};
  const trends=(n=9)=>{for(let i=0;i<n;i++){const base=160+i*32,phase=random()*4;const pts=trace(t=>base+38*Math.sin(t*4.2+phase)+20*Math.cos(t*9.6+phase)+jitter(6),color(i+1),i%4===0?1.65:1.05,.56,52);pts.forEach(([x,y],j)=>{if(j%7===0&&random()>.22)point(x,y,2.5+random()*2,color(i),.76);});}};
  switch(seed){
    case 11:{
      const fn=t=>385-145*t+52*Math.sin(t*5.8);
      band(fn,t=>42+45*Math.sin(t*2.6)**2,mineral,.13);
      for(let i=0;i<11;i++){const k=i-5,phase=random()*1.7;const pts=trace(t=>fn(t)+k*23+55*Math.sin(t*5.2+phase+k*.14)+jitter(8),color(i+1),i%4===0?1.8:1.05,.53+random()*.23,63);pts.forEach(([x,y],j)=>{if(j%9===0)point(x,y,2.4+random()*2,color(i+2),.72);});}
      scatter(130,fn,135);for(let i=0;i<20;i++){const x=10+i*58;interval(x,fn(x/1000)+jitter(155),25+random()*55,color(i+7),i);}break;}
    case 21:{const fn=t=>530-385*t+55*Math.sin(t*3.2);band(fn,t=>35+47*(t-.55)**2,mineral,.17);trace(fn,mineral,2,.84);trace(t=>fn(t)+120,ink,1,.36);scatter(225,fn,108);break;}
    case 32:sequence(12);trends(5);for(let i=0;i<8;i++)line(40+i*138,80,40+i*138,595,mineral,.8,.28);break;
    case 73:density();for(let i=0;i<31;i++){let x=-50+i*38,y=300+normal()*105;interval(x,y,32+random()*95,color(i),i);for(let j=0;j<3;j++)point(x+jitter(26),y+normal()*90,2.3,color(i+j),.47);}break;
    case 84:clusters(240);for(let i=0;i<3;i++){const X=130+i*360;path(`M${X-100} 410 Q${X-150} 160 ${X+90} 210T${X+160} 440`,mineral,1.15,.38);}break;
    case 95:{const fn=t=>545-430/(1+Math.exp(-7*(t-.52)));band(fn,t=>25+33*Math.sin(t*3)**2,mineral,.15);for(let i=0;i<7;i++)trace(t=>fn(t)+(i-3)*25+14*Math.sin(t*8+i),color(i+1),i===3?1.9:1.05,.63);scatter(150,fn,85);break;}
    case 106:clusters(150,true);break;
    case 117:matrix(16,54);for(let i=0;i<9;i++)line(-120,90+i*57,1120,90+i*57,mineral,.75,.23);break;
    case 128:{for(let r=0;r<8;r++){let y=520-r*57;for(let i=0;i<30;i++){let x=-50+i*41;if(random()<.24+r*.065){line(x,y,x+18+random()*35,y,color(i+r),1.4,.56);point(x,y,3+random()*2,color(i+r),.72);}}}trace(t=>565-430*t+48*Math.sin(t*4),mineral,1.6,.64);break;}
    case 130:clusters(100);sequence(4);break;
    case 140:sequence(mini?5:10,1);break;
    case 141:trends(mini?4:9);matrix(9,42,1);break;
    case 142:matrix(mini?8:15,mini?28:51);density();break;
    case 143:clusters(mini?55:175,true);break;
    case 41:sequence(5);trends(3);break;
    case 44:trends(5);break;
    case 47:for(let i=0;i<17;i++)interval(i*66,280+normal()*160,55+random()*100,color(i),i);break;
    case 53:clusters(65);break;
    case 59:{const fn=t=>520-350*t+44*Math.sin(t*5);band(fn,()=>60);trace(fn,mineral,1.8,.8);scatter(60,fn,70);break;}
    case 67:matrix(8,30);break;
    case 69:clusters(55,true);break;
    default:scatter(100,t=>410-160*t,95);
  }
  el.setAttribute('aria-hidden','true');
  el.innerHTML=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 650" preserveAspectRatio="${el.classList.contains('mini-field')?'xMidYMid meet':'xMidYMid slice'}" aria-hidden="true" focusable="false">${out.join('')}</svg>`;
}

  function mountFields(){
  const newField=(parent,seed,cls,prepend=false)=>{const el=document.createElement('div');el.className='field '+cls;el.dataset.seed=seed;prepend?parent.prepend(el):parent.append(el);};
  document.querySelectorAll('.personal-entry').forEach((entry,i)=>{const svg=entry.querySelector('svg');if(svg){svg.remove();newField(entry,i===3?144:i===4?143:140+i,'archive-entry-field');}});
  const personal=document.querySelector('.personal-main');if(personal)newField(personal,130,'archive-overview-field',true);
  const archive=document.querySelector('[data-archive-field]');if(archive)newField(archive,archive.dataset.archiveField,'archive-page-field',true);
  document.querySelectorAll('.field[data-seed]').forEach(makeField);
}
  mountFields();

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
