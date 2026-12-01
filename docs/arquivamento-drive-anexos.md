# Arquivamento de anexos no Drive

O RH salva primeiro os anexos em buckets privados do Supabase. A migração `20261201200000_drive_archive_queue.sql` cria uma fila privada e adiciona automaticamente à fila:

- fotos dos vales e boletos de multas, na pasta `VALES E MULTAS` do colaborador;
- comprovantes de ocorrências de ponto, na pasta `REGISTROS DE PONTO` do colaborador.

Os nomes são montados com o tipo de documento, nome do colaborador, descrição/placa e competência ou data. O worker verifica o vínculo da pasta com o colaborador e confirma o arquivo e o destino no Drive. Ele evita duplicatas e tenta novamente em falhas temporárias.

## Ativação do worker

O código está em `integrations/google-apps-script/RH_Anexos_Drive.gs` e depende de `RH_Drive_Automacoes.gs`. No projeto Apps Script do RH, os dois arquivos devem estar atualizados. Depois de autorizar os escopos de Drive, execute uma vez `instalarArquivamentoAnexosDriveRH`; o acionador chama `processarAnexosDriveRH` a cada minuto. A fila permanece sem processamento enquanto esse acionador não for instalado.

Atestados, avisos/rescisões e comprovantes de treinamento já têm fluxos próprios; este worker cobre os anexos de vales/multas e ocorrências de ponto.
