# Ativar lembrete mensal de vales

A função `vales-monthly-reminder` monta o Excel da competência, envia-o ao perfil administrador escolhido e registra o resultado no Supabase. O destinatário e o endereço de resposta usam o e-mail atual desse perfil.

## Configuração

A chave transacional do Brevo fica criptografada no Supabase Vault do RH. A função lê os dois segredos por uma view acessível somente ao `service_role`; a chave não vai ao navegador nem ao repositório. O remetente configurado é o endereço verificado já usado pelo projeto PROMOTORES (`backofficeprimeios@gmail.com`). O e-mail do administrador master recebe o lembrete e é usado para respostas. Se o e-mail do perfil master mudar, o próximo envio acompanha a alteração.

O lembrete é configurado em **Vales → Lembrete para enviar ao DP**. A migração `20261201190000_vales_brevo_secret_storage.sql` publica a view restrita que conecta a função ao Vault.

## Agenda e conteúdo

O job do Supabase chama a função diariamente às 17h, horário de São Paulo. A função só envia no último dia útil da competência, considerando fins de semana, feriados nacionais, Paixão de Cristo e o feriado estadual da Bahia. Pontos facultativos e feriados municipais não são incluídos.

O anexo Excel contém nome, CPF, unidade, tipo do desconto, descrição, parcela, competência, valor e observação. Apenas parcelas pendentes da competência entram no arquivo. O histórico de envio fica no painel de Vales.

## Fluxo de multas de trânsito

A página aceita multas de motoristas: permite registrar primeiro os dados da notificação (motorista, placa, data, auto e código) como **Aguardando boleto**, sem valor e sem criar parcelas. Essa etapa fica fora dos totais de desconto e do Excel de folha. Quando o boleto chegar, o RH completa o cadastro com valor, anexa o boleto, escolhe o número de parcelas e a competência da folha; só então as parcelas entram nos relatórios. A competência representa o mês da folha descontada, mesmo que seu pagamento ocorra no mês seguinte. Vales simples continuam disponíveis no mesmo cadastro.
