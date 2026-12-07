'use strict';

(() => {
 const selector='table[data-rh-mobile-records]';
 const prepared=new WeakSet();

 function mount(table){
  if(prepared.has(table)||!table.tHead?.rows.length||!table.tBodies.length)return;
  prepared.add(table);
  table.setAttribute('role','table');
  const headers=Array.from(table.tHead.rows[table.tHead.rows.length-1].cells);
  const label=cell=>{
   const source=cell.querySelector('.rh-sort-heading')||cell;
   return Array.from(source.childNodes).filter(node=>node.nodeType===Node.TEXT_NODE)
    .map(node=>node.textContent).join(' ').trim()||source.textContent.trim();
  };
  const sortable=headers.filter(cell=>cell.dataset.sortType);
  if(sortable.length){
   const sort=document.createElement('select');
   sort.className='rh-mobile-table-sort';
   sort.setAttribute('aria-label','Ordenar registros');
   sort.append(new Option('Ordenar por…',''));
   sortable.forEach((cell,index)=>sort.append(new Option(label(cell),String(index+1))));
   sort.addEventListener('change',()=>{
    const header=sortable[Number(sort.value)-1];
    header?.querySelector('.rh-sort-heading')?.click();
    sort.value='';
   });
   table.before(sort);
  }
  for(const body of table.tBodies){
   body.setAttribute('role','rowgroup');
   const labelRow=row=>{
    if(row.tagName!=='TR')return;
    row.setAttribute('role','row');
    let index=0;
    for(const cell of row.cells){
     cell.setAttribute('role','cell');
     const show=table.dataset.rhMobileRecords==='all'||(index!==0&&index!==headers.length-1);
     cell.dataset.mobileLabel=show&&cell.colSpan===1&&headers[index]?label(headers[index]):'';
     index+=cell.colSpan;
    }
   };
   Array.from(body.rows).forEach(labelRow);
   new MutationObserver(changes=>{
    for(const change of changes)change.addedNodes.forEach(labelRow);
   }).observe(body,{childList:true});
  }
 }

 document.querySelectorAll(selector).forEach(mount);
 const app=document.querySelector('#root');
 if(app){
  new MutationObserver(changes=>{
   for(const change of changes)for(const node of change.addedNodes){
    if(node.nodeType!==Node.ELEMENT_NODE)continue;
    if(node.matches(selector))mount(node);
    node.querySelectorAll(selector).forEach(mount);
   }
  }).observe(app,{childList:true,subtree:true});
 }
})();
