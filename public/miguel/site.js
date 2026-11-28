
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
    const seed = Number(el.dataset.seed || 1);
    const density = Number(el.dataset.density || 62);
    const hotEvery = Math.max(8, Number(el.dataset.hot || 17));
    const random = rng(seed * 7919 + 17);
    const w = 1000, h = 650;
    const anchors = [
      {x: 210 + random()*130, y: 140 + random()*120},
      {x: 490 + random()*150, y: 270 + random()*110},
      {x: 760 + random()*100, y: 420 + random()*100}
    ];
    const points = [];
    for (let i=0;i<density;i++) {
      const phase = i/(density-1);
      const anchor = anchors[Math.min(2, Math.floor(phase*3))];
      const drift = (random()-.5)*210;
      const x = 90 + phase*820 + drift*.32;
      const y = anchor.y + (phase-.5)*170 + (random()-.5)*260;
      points.push({x,y,r:1.3+random()*3.2});
    }

    let svg = '<svg viewBox="0 0 1000 650" preserveAspectRatio="xMidYMid meet" aria-hidden="true">';
    anchors.forEach((a,i) => {
      const y2 = 60 + i*180 + random()*80;
      svg += '<line class="f-stem" x1="'+a.x.toFixed(1)+'" y1="'+Math.max(30,a.y-200).toFixed(1)+'" x2="'+a.x.toFixed(1)+'" y2="'+Math.min(620,a.y+230).toFixed(1)+'"/>';
      svg += '<line class="f-line" x1="'+Math.max(20,a.x-115).toFixed(1)+'" y1="'+a.y.toFixed(1)+'" x2="'+Math.min(980,a.x+150).toFixed(1)+'" y2="'+y2.toFixed(1)+'"/>';
    });

    points.forEach((p,i) => {
      const nearest = anchors.reduce((best,a) => {
        const d = (a.x-p.x)*(a.x-p.x)+(a.y-p.y)*(a.y-p.y);
        return d < best.d ? {a,d} : best;
      }, {a:anchors[0], d:Infinity}).a;
      if (i % 3 === 0) {
        svg += '<line class="f-line" x1="'+p.x.toFixed(1)+'" y1="'+p.y.toFixed(1)+'" x2="'+nearest.x.toFixed(1)+'" y2="'+nearest.y.toFixed(1)+'"/>';
      }
      const cls = i % hotEvery === 0 ? 'f-point f-hot' : (i % (hotEvery+5) === 0 ? 'f-point f-mint' : 'f-point');
      svg += '<circle class="'+cls+'" cx="'+p.x.toFixed(1)+'" cy="'+p.y.toFixed(1)+'" r="'+p.r.toFixed(1)+'"/>';
    });

    for (let i=0;i<9;i++) {
      const x = 115 + random()*760;
      const y = 70 + random()*500;
      const len = 45 + random()*130;
      svg += '<line class="f-stem" x1="'+x.toFixed(1)+'" y1="'+y.toFixed(1)+'" x2="'+x.toFixed(1)+'" y2="'+Math.min(620,y+len).toFixed(1)+'"/>';
    }
    svg += '</svg>';
    el.innerHTML = svg;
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
