# RSVP e lista de convidados

O Google autentica o convidado via Managed Better Auth. O SDK da Neon processa o retorno do OAuth, cria os cookies e verifica a sessão nas operações do servidor. O aplicativo usa o ID autenticado para vincular o perfil, a resposta e a figurinha da praia ao evento ativo. A configuração da Neon está no [guia de operações](operations.md#local-setup).

A seção de presença mostra a contagem de confirmações. O botão **Descubra quem já confirmou presença!** carrega os primeiros nomes compartilhados e as fotos autorizadas. A lista pode ser fechada a qualquer momento, e o formulário de confirmação fica disponível independentemente da lista.

## Acesso do organizador

Entre pelo convite com a conta Google do organizador. No painel **Auth → Users** da mesma branch Neon, copie o ID dessa conta. Configure `ORGANIZER_USER_ID` e a URL administrativa em `.env.dev-admin` para desenvolvimento ou `.env.admin` para produção. Esses arquivos são ignorados pelo Git. Os IDs de Auth podem diferir entre ambientes, mesmo para a mesma conta Google. Execute o comando correspondente:

```sh
npm run db:organizer:dev
npm run db:organizer:production
```

O comando verifica o destino e confirma que o ID existe na tabela de usuários do Neon Auth antes de autorizar. Pode ser repetido sem duplicar a autorização. Desenvolvimento exige `DEV_DATABASE_IDENTITY`, conforme o [guia de operações](operations.md). Um PostgreSQL local sem Neon Auth não permite validar o usuário; use a branch Neon correspondente. Não coloque o ID em arquivos públicos ou variáveis do navegador.

Abra `/organizador` com essa conta para ler respostas, exportar CSV e ocultar ou restaurar convidados. A autorização é consultada também na exportação e na moderação. Abra **Configurações do evento** para editar o convite. Ocultar tira o convidado da lista pública, das contagens e do mapa. A atualização de RSVP feita pelo convidado preserva a moderação.

## Código opcional de convite

Por padrão, qualquer conta autenticada pode criar uma primeira resposta. Para exigir um código compartilhado, use a conexão administrativa e grave um hash. Depois da primeira resposta, o mesmo convidado pode editar sem reapresentar o código.

```sql
update pesca.invitation_settings
set code_hash = extensions.crypt('SUBSTITUA-POR-UM-CODIGO', extensions.gen_salt('bf'))
where id;
```

## Banco e autorização

- `db/001_initial.sql` cria o schema `pesca`, funções e privilégios. O login `pesca_runtime` pode executar as funções concedidas e não possui acesso direto às tabelas. O Data API da Neon não é necessário.
- Os IDs de conta são armazenados como texto. O app recebe o ID da sessão verificada pela Neon a cada operação protegida e passa esse valor como parâmetro SQL separado. O código de banco roda no servidor. O navegador não recebe a conexão PostgreSQL.
- O PostgreSQL mantém o perfil e o RSVP em uma operação atômica, guarda uma figurinha por evento, conta e cena, restringe as gravações de figurinha a confirmações elegíveis e valida a autorização de organizador. Limites de gravação valem por conta e operação.
- As funções públicas retornam contagens e dados explicitamente consentidos. Nome completo, mensagem privada, e-mail e ID da conta ficam fora da leitura pública. Uma figurinha privada aparece para o dono.
- O schema da aplicação é independente do schema gerenciado de identidade. As tabelas da aplicação mantêm a cascata de perfil para RSVP, foto e figurinha dentro do evento. Para atender a uma solicitação de exclusão, o operador deve localizar os perfis pelo ID da conta e selecionar os eventos abrangidos pela solicitação. Se uma conta for removida no painel da Neon, revise os perfis dessa conta em todos os eventos, a autorização de organizador, os contadores e eventuais exportações armazenadas. [Configuração e reutilização do convite](EVENTS.md)

## Verificação no ambiente hospedado

1. Em janela anônima, abra o convite sem sessão e confirme que as seis seções e o álbum carregam.
2. Entre com uma conta Google. Confirme o retorno à seção RSVP, salve uma resposta privada, recarregue e edite. Escolha uma figurinha e confirme que a posição reaparece após recarregar.
3. Em outra sessão, confirme que a resposta e figurinha privadas permanecem restritas à primeira conta. Ative o consentimento e verifique o primeiro nome e a figurinha. Altere para **Talvez** e confira que ambos somem da leitura pública.
4. Teste `/organizador` e a exportação com uma conta comum e com a conta autorizada. Oculte e restaure uma resposta. Saia e confira que a sessão e o acesso terminam.
