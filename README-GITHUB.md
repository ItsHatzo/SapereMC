# Preparação para GitHub

Este pacote foi preparado para publicar o código-fonte sem incluir dados locais ou credenciais.

## Instalação

1. Instale uma versão LTS do Node.js.
2. Abra o terminal nesta pasta (`DiscordBot`).
3. Execute `npm install`.
4. Copie `.env.example` para `.env`.
5. Abra `.env` e substitua `COLOQUE_SEU_TOKEN_AQUI` pelo token do seu bot.
6. Execute `npm start`.

## Registrar/atualizar comandos slash

Execute:

```bash
npm run deploy
```

## Dados locais

O banco SQLite fica em `data/bot.sqlite` e é criado automaticamente pelo código quando o bot inicia.
A pasta `data/` foi removida deste pacote porque contém configurações locais do servidor. Ao iniciar pela primeira vez, o bot criará um banco vazio.

**Atenção:** se você já tinha configurações salvas no banco antigo, faça uma cópia privada dele antes de iniciar esta versão. Não publique o banco antigo no GitHub.

## Segurança

- Não publique `.env`.
- Não cole tokens em arquivos `.js`.
- Se um token já tiver sido publicado, regenere-o no Discord Developer Portal.
