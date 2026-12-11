'use strict';

const RHFeriasPlanilha = (() => {
 const sheetName='Preencher provisões';
 const legacyHeaders=['Colaborador','Filial','Setor','Período aquisitivo','Vencimento','Início atual','Gozo atual','Abono atual','Início proposto','Dias de gozo','Dias de abono','Referência RH'];
 const previousHeaders=[...legacyHeaders.slice(0,5),'Conceder até',...legacyHeaders.slice(5)];
 const headers=['CPF','CNPJ da empresa de registro',...previousHeaders];
 const version='RH-FERIAS-3';
 const editableColumns=[12,13,14];
 const [proposedStart,gozoDays]=editableColumns;
 const blank=value=>value==null||typeof value==='string'&&!value.trim();

 async function addSheet(workbook, records){
  const sheet=workbook.addWorksheet(sheetName,{views:[{state:'frozen',ySplit:3}]});
  workbook.views=[{activeTab:workbook.worksheets.indexOf(sheet)}];
  [16,29,32,15,19,25,15,16,15,13,13,16,14,14,18].forEach((width,i)=>{sheet.getColumn(i+1).width=width;});
  sheet.getColumn(15).hidden=true;
  sheet.getCell('O1').value=version;
  sheet.mergeCells('A1:N1');
  sheet.getCell('A1').value='PRIME RH · Planejamento de férias';
  sheet.getCell('A1').font={name:'Aptos',size:14,bold:true,color:{argb:'FF123B59'}};
  sheet.getRow(1).height=24;
  sheet.mergeCells('A2:N2');
  sheet.getCell('A2').value='Conceder até indica 34 dias corridos antes do vencimento oficial. Edite as células verdes. Para uma nova provisão, informe início e dias de gozo. Vazio preserva os dados atuais. Digite 0 para retirar o abono.';
  sheet.getCell('A2').alignment={wrapText:true,vertical:'middle'};
  sheet.getRow(2).height=32;
  sheet.getRow(3).values=headers;
  sheet.getRow(3).eachCell(cell=>{
   cell.font={name:'Aptos',size:10,bold:true,color:{argb:'FFFFFFFF'}};
   cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF123B59'}};
  });
  for(const record of records){
   const row=sheet.addRow([...record.labels,null,null,null,JSON.stringify(record.reference)]);
   row.font={name:'Aptos',size:10};
   row.getCell(8).numFmt='dd/mm/yyyy';
   if(!record.editable)continue;
   for(const col of editableColumns){
    const cell=row.getCell(col);
    cell.protection={locked:false};
    cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE4F2EA'}};
    cell.dataValidation={allowBlank:true,showInputMessage:true,showErrorMessage:true,errorStyle:'stop',
     ...(col===proposedStart?{type:'date',operator:'between',formulae:[new Date(Date.UTC(1900,0,1)),new Date(Date.UTC(9999,11,31))],promptTitle:'Data de início',prompt:'Use DD/MM/AAAA. De segunda a quarta, exceto feriado nacional.',error:'Digite uma data válida.'}:
       {type:'whole',operator:'between',formulae:col===gozoDays?[1,record.maxGozo]:[0,record.maxAbono],promptTitle:'Dias inteiros',prompt:col===gozoDays?'Informe os dias corridos de gozo.':'Informe os dias de abono. Use 0 se não houver.',error:'Informe um número inteiro dentro do limite do período.'})};
    if(col===proposedStart)cell.numFmt='dd/mm/yyyy';
   }
  }
  // No Excel, uma aba protegida só permite usar filtros já criados.
  sheet.autoFilter='A3:N'+sheet.rowCount;
  await sheet.protect('',{selectLockedCells:true,selectUnlockedCells:true,autoFilter:true});
 }

 async function addTeamSheet(workbook, records, asOf){
  const sheet=workbook.addWorksheet('Equipe de férias',{views:[{state:'frozen',ySplit:3,xSplit:1}]});
  const headers=['Colaborador','Filial','Setor','Função','Empresa registrada','Admissão','Situação','Aquisitivo de referência','Início concessivo','Vencimento oficial','Conceder até','Planejar a partir de','Saldo registrado','Origem','Próximo aquisitivo','Próximo início concessivo','Próximo vencimento oficial'];
  const widths=[34,16,21,24,30,15,35,27,19,21,17,21,18,16,27,23,25];
  widths.forEach((width,i)=>{sheet.getColumn(i+1).width=width;});
  sheet.mergeCells('A1:Q1');sheet.getCell('A1').value='PRIME RH · Equipe de férias · '+asOf;
  sheet.getCell('A1').font={name:'Aptos',size:14,bold:true,color:{argb:'FF123B59'}};
  sheet.getRow(1).height=24;
  sheet.mergeCells('A2:Q2');sheet.getCell('A2').value='Visão dos vínculos ativos na data da exportação. Respeita os filtros de equipe, não os filtros de situação ou período. Projeções não confirmam saldo. Para importar alterações, use Preencher provisões.';
  sheet.getCell('A2').alignment={wrapText:true,vertical:'middle'};
  sheet.getRow(2).height=32;
  sheet.getRow(3).values=headers;sheet.getRow(3).height=25;
  sheet.getRow(3).eachCell(cell=>{
   cell.font={name:'Aptos',size:10,bold:true,color:{argb:'FFFFFFFF'}};
   cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF123B59'}};
   cell.alignment={vertical:'middle',wrapText:true};
  });
  for(const record of records){
   const row=sheet.addRow(record);row.font={name:'Aptos',size:10};
   for(const col of [6,9,10,11,12,16,17])row.getCell(col).numFmt='dd/mm/yyyy';
  }
  sheet.autoFilter='A3:Q'+sheet.rowCount;
  await sheet.protect('',{selectLockedCells:true,autoFilter:true});
  const activeTab=workbook.worksheets.indexOf(sheet);
  workbook.views=[{activeTab,firstSheet:activeTab}];
 }
 function rows(workbook, parseDate){
  const sheet=workbook.getWorksheet(sheetName);
  const layouts=[
   {marker:'O1',version,headers,columns:editableColumns,reference:15},
   {marker:'M1',version:'RH-FERIAS-2',headers:previousHeaders,columns:[10,11,12],reference:13},
   {marker:'L1',version:'RH-FERIAS-1',headers:legacyHeaders,columns:[9,10,11],reference:12}
  ];
  const layout=sheet&&layouts.find(candidate=>sheet.getCell(candidate.marker).value===candidate.version
   &&candidate.headers.every((name,i)=>sheet.getRow(3).getCell(i+1).value===name));
  if(!layout){
   throw Error('Layout inválido. Use uma planilha gerada em Exportar Excel e mantenha as colunas originais.');
  }
  if(sheet.rowCount>10004)throw Error('A planilha excede o limite de 10.000 linhas.');
  const entries=[],errors=[],keys=new Set();
  let ignored=0;
  sheet.eachRow((row,index)=>{
   if(index<4)return;
   const [date,gozo,abono]=layout.columns.map(col=>row.getCell(col).value);
   if([date,gozo,abono].every(blank)){ignored++;return;}
   try{
    const ref=JSON.parse(row.getCell(layout.reference).value);
    if(!ref||typeof ref.employee!=='string'||!parseDate(ref.period)||keys.has(ref.employee+'|'+ref.period))throw Error('Referência ausente ou duplicada.');
    keys.add(ref.employee+'|'+ref.period);
    const literal=(value,min,max)=>{
     if(blank(value))return null;
     if(typeof value!=='number'&&!(typeof value==='string'&&/^\d+$/.test(value.trim())))throw Error('Use números inteiros para os dias.');
     if(!Number.isInteger(Number(value))||Number(value)<min||Number(value)>max)throw Error('Quantidade de dias inválida.');
     return Number(value);
    };
    let start=null;
    if(!blank(date)){
     const match=typeof date==='string'&&date.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
     start=parseDate(date instanceof Date&&!isNaN(date)?date.toISOString().slice(0,10):match?match[3]+'-'+match[2]+'-'+match[1]:date);
     if(!start)throw Error('Data inválida. Use DD/MM/AAAA.');
    }
    entries.push({index,ref,start,gozo:literal(gozo,1,30),abono:literal(abono,0,10)});
   }catch(error){errors.push('Linha '+index+' · '+error.message);}
  });
  return {entries,errors,ignored};
 }
 return {addSheet,addTeamSheet,rows};
})();
if(typeof module!=='undefined')module.exports=RHFeriasPlanilha;
