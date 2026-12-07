const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),V=require('../assets/js/rh-ferias-core.js');
const employee={id:'e',admissao:'2025-01-02',nome:'DEMONSTRAÇÃO'},period={id:'p',funcionario_id:'e',inicio:'2025-01-02',fim:'2026-01-01',prazo_concessivo:'2027-01-01',direito:30,gozo_base:0,abono_base:0,phase:'adquirido'},entry={periodo_id:'p',status:'programado',inicio:'2026-11-03',fim:'2026-11-22',dias_gozo:20,dias_abono:10};
test('20 dias programados e 10 de abono cobrem 30 dias sem quitar saldo',()=>{const c=V.coverage(period,[entry]);assert.equal(c.balance,30);assert.equal(c.scheduled,30);assert.equal(c.uncovered,0);const d=V.deadlines([period],[entry],'2026-10-27');assert.equal(d.pending.length,0);assert.equal(d.covered.length,1);});
test('programação parcial, cancelada, de outro período e fora do prazo mantêm os alertas corretos',()=>{for(const [launch,expected] of [[{...entry,dias_abono:0},10],[{...entry,status:'cancelado'},30],[{...entry,periodo_id:'other'},30],[{...entry,fim:'2027-01-02'},30],[{...entry,fim:null},30]])assert.equal(V.coverage(period,[launch]).uncovered,expected);});
test('provisão e programação do mesmo período não duplicam a cobertura',()=>{const provision={funcionario_id:'e',periodo_inicio:period.inicio,status:'ativa',data_inicio:'2026-11-03',dias_provisionados:20};assert.equal(V.coverage(period,[{...entry,dias_abono:0}],provision).uncovered,10);assert.equal(V.coverage(period,[],{...provision,funcionario_id:'other'}).uncovered,30);});
function rows(month,entries=[entry],provisions=[],today='2026-10-27'){const source=fs.readFileSync(require.resolve('../assets/js/ferias-provisoes.js'),'utf8'),context={V,month,year:month?month.slice(0,4):'2026',RH:{today:()=>today},employees:[employee],periods:[period],launches:entries,provisions};vm.createContext(context);vm.runInContext(source.slice(source.indexOf('function periodsFor('),source.indexOf('function render(){')),context);return context.sourceRows();}
test('visão anual e meses de saída e vencimento reconhecem a programação futura',()=>{for(const month of [null,'2026-11','2026-12','2027-01']){const found=rows(month).find(r=>r.period.inicio===period.inicio);assert(found,month);assert.equal(found.type,'provision');assert.equal(found.uncovered,0);assert.equal(found.scheduledDays,30);assert(!found.situations.includes('sem_provisao'));}});
test('visão mensal mantém saldo parcial sem cobertura e ignora cancelamentos',()=>{assert.equal(rows('2026-12',[{...entry,dias_abono:0}])[0].uncovered,10);assert.equal(rows('2026-12',[{...entry,status:'cancelado'}])[0].uncovered,30);});

test('provisão acompanha as datas de gozo sem consumir o saldo',()=>{
 const provision={funcionario_id:'e',periodo_inicio:period.inicio,status:'ativa',data_inicio:entry.inicio,dias_provisionados:30,dias_abono:10};
 for(const [today,stage] of [['2026-11-02','provisionadas'],['2026-11-03','em_andamento'],['2026-11-22','em_andamento'],['2026-11-23','concluidas']]){
  const [row]=rows('2026-11',[],[provision],today);
  assert.deepEqual([...row.situations],[stage]);
  assert.equal(row.plan.end,'2026-11-22');
  assert.equal(row.balance,30);
 }
});

test('abono respeita o teto e o direito do período',()=>{
 assert.equal(V.provisionDays(20,10,30),30);
 assert.throws(()=>V.provisionDays(19,11,30));
 assert.throws(()=>V.provisionDays(14,7,18));
 assert.throws(()=>V.provisionDays(20,9,30,2));
});
