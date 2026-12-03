/* Native select fallback for iPhones/iPads with iOS 15 or earlier.
 * Keep the original select in the form: validation, data and listeners are unchanged.
 */
(function () {
  'use strict';
  const ua = navigator.userAgent;
  const ios = /(?:CPU (?:iPhone )?OS|iPhone OS) (\d+)[_.]/.exec(ua);
  if (!ios || Number(ios[1]) > 15 || !/iPhone|iPad|iPod/.test(ua)) return;

  let active = null, touch = null, lastTap = null;
  const doc = document;
  const make = (tag, label) => {
    const element = doc.createElement(tag);
    if (label !== undefined) element.textContent = label;
    return element;
  };
  const paint = (element, css) => Object.assign(element.style, css);
  const targetSelect = event => {
    const node = event.target;
    const select = node && typeof node.closest === 'function' && node.closest('select');
    return select && !select.multiple && select.size <= 1 && !select.matches(':disabled') &&
      !select.closest('[data-rh-native-select]') ? select : null;
  };
  const disabled = option => option.disabled || (option.parentElement.tagName === 'OPTGROUP' && option.parentElement.disabled);
  const visible = option => !option.hidden && !option.hasAttribute('hidden') && !option.parentElement.hidden;
  const stop = event => { if (event.cancelable) event.preventDefault(); event.stopImmediatePropagation(); };
  function nameOf(select) {
    const ids = (select.getAttribute('aria-labelledby') || '').trim().split(/\s+/).filter(Boolean);
    const linked = ids.map(id => doc.getElementById(id)?.textContent.trim()).filter(Boolean).join(' ');
    return linked || select.getAttribute('aria-label') ||
      [...(select.labels || [])].map(label => [...label.childNodes].filter(node => node !== select)
        .map(node => node.textContent.trim()).filter(Boolean).join(' ')).filter(Boolean).join(' ') ||
      'Selecione uma opção';
  }
  function close(restore = true) {
    if (!active) return;
    const {overlay, opener, restoreFocus, overflow} = active;
    active = null;
    overlay.remove();
    doc.body.style.overflow = overflow;
    if (restore && restoreFocus && opener.isConnected) opener.focus({preventScroll:true});
  }
  function show(select, restoreFocus) {
    if (active || !select.isConnected) return;
    const overlay = make('div'), dialog = make('section'), title = make('h2', nameOf(select));
    const quit = make('button', 'Fechar');
    const heading = make('div'), list = make('div');
    const dark = doc.documentElement.getAttribute('data-rh-theme') === 'dark';
    const bg = dark ? '#132630' : '#fff', fg = dark ? '#eff7fa' : '#19333f', border = dark ? '#4d6571' : '#bdccd2';
    const normalButton = {font:'inherit',minHeight:'44px',color:fg,background:bg,border:'1px solid '+border,borderRadius:'8px',padding:'8px 12px',whiteSpace:'normal',overflowWrap:'anywhere'};
    paint(overlay,{position:'fixed',inset:'0',zIndex:'2147483647',background:'rgba(7,21,31,.62)',display:'flex',alignItems:'center',justifyContent:'center',padding:'12px',boxSizing:'border-box'});
    paint(dialog,{width:'100%',maxWidth:'520px',maxHeight:'85vh',background:bg,color:fg,borderRadius:'12px',padding:'14px',boxSizing:'border-box',display:'flex',flexDirection:'column',gap:'10px'});
    paint(heading,{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'12px'});
    paint(title,{margin:'0',fontSize:'17px',overflowWrap:'anywhere'});
    paint(list,{maxHeight:'62vh',overflowY:'auto',overscrollBehavior:'contain',WebkitOverflowScrolling:'touch',touchAction:'pan-y',display:'flex',flexDirection:'column',gap:'6px'});
    paint(quit,normalButton);
    quit.type = 'button';
    quit.addEventListener('click', () => close());
    const id = 'rh-ios-select-title';
    title.id = id;
    overlay.setAttribute('data-rh-ios-picker','');
    dialog.setAttribute('role','dialog');
    dialog.setAttribute('aria-modal','true');
    dialog.setAttribute('aria-labelledby',id);
    heading.append(title,quit);
    let previousGroup = null;
    let count = 0;
    for (const option of select.options) {
      if (!visible(option)) continue;
      const group = option.parentElement;
      if (group.tagName === 'OPTGROUP' && group !== previousGroup) {
        const caption = make('strong', group.label);
        paint(caption,{padding:'5px 2px',fontSize:'13px'});
        list.append(caption);
      }
      previousGroup = group;
      const item = make('button', option.label);
      item.type = 'button';
      item.disabled = disabled(option);
      item.setAttribute('aria-pressed', String(option.selected));
      paint(item, {...normalButton,textAlign:'left',flexShrink:'0',opacity:item.disabled?'.55':'1',fontWeight:option.selected?'700':'400'});
      if (option.selected) item.style.borderColor = '#42879e';
      item.addEventListener('click', () => {
        const index = [...select.options].indexOf(option);
        if (index < 0 || !select.isConnected || select.matches(':disabled') || disabled(option) || !visible(option)) { close(); return; }
        const changed = select.selectedIndex !== index;
        if (changed) select.selectedIndex = index;
        close();
        if (changed) {
          select.dispatchEvent(new Event('input',{bubbles:true}));
          select.dispatchEvent(new Event('change',{bubbles:true}));
        }
      });
      list.append(item);
      count++;
    }
    if (!count) list.append(make('p', 'Nenhuma opção disponível.'));
    dialog.append(heading,list);
    overlay.append(dialog);
    overlay.addEventListener('click',event=>{if(event.target===overlay)close();});
    overlay.addEventListener('keydown',event=>{
      if(event.key==='Escape'){stop(event);close();return;}
      if(event.key!=='Tab')return;
      const buttons=[...dialog.querySelectorAll('button:not(:disabled)')];
      const first=buttons[0], last=buttons[buttons.length-1];
      if(event.shiftKey&&doc.activeElement===first){stop(event);last.focus();}
      else if(!event.shiftKey&&doc.activeElement===last){stop(event);first.focus();}
    });
    active={overlay,opener:select,restoreFocus,overflow:doc.body.style.overflow};
    doc.body.append(overlay);
    doc.body.style.overflow='hidden';
    quit.focus({preventScroll:true});
    const selected = list.querySelector('button[aria-pressed="true"]');
    if (selected && selected.offsetTop > list.scrollTop + list.clientHeight - selected.offsetHeight) {
      list.scrollTop = selected.offsetTop - list.offsetTop;
    }
  }
  doc.addEventListener('touchstart',event=>{
    const select=targetSelect(event), point=event.touches[0];
    touch=select&&event.touches.length===1?{select,x:point.clientX,y:point.clientY}:null;
  },{capture:true,passive:true});
  doc.addEventListener('touchcancel',()=>{touch=null;},true);
  doc.addEventListener('touchend',event=>{
    const start=touch;
    touch=null;
    const point=event.changedTouches[0];
    if(!start||!point||!event.cancelable||targetSelect(event)!==start.select||
      Math.hypot(point.clientX-start.x,point.clientY-start.y)>10) return;
    lastTap={select:start.select,until:Date.now()+500};
    stop(event);
    show(start.select,false);
  },{capture:true,passive:false});
  doc.addEventListener('mousedown',event=>{
    if(event.button===0&&targetSelect(event)&&event.cancelable)event.preventDefault();
  },true);
  doc.addEventListener('click',event=>{
    const select=targetSelect(event);
    if(!select||!event.cancelable)return;
    stop(event);
    if(lastTap&&lastTap.select===select&&lastTap.until>Date.now())return;
    show(select,event.detail===0);
  },true);
  doc.addEventListener('keydown',event=>{
    const select=targetSelect(event);
    if(!select||!['Enter',' ','ArrowDown','ArrowUp'].includes(event.key))return;
    stop(event);
    show(select,true);
  },true);
})();
