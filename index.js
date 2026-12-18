require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { Client, Collection, GatewayIntentBits, MessageFlags } = require('discord.js');
require('./database/database');

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent
    ]
});

// Carrega os comandos da pasta src/commands
client.commands = new Collection();
const commandsPath = path.join(__dirname, 'commands');
const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.js'));

for (const file of commandFiles) {
    const command = require(path.join(commandsPath, file));
    if ('data' in command && 'execute' in command) {
        client.commands.set(command.data.name, command);
    }
}

// Carrega os eventos da pasta src/events
const eventsPath = path.join(__dirname, 'events');
const eventFiles = fs.readdirSync(eventsPath).filter(file => file.endsWith('.js'));

for (const file of eventFiles) {
    const event = require(path.join(eventsPath, file));
    if (event.once) {
        client.once(event.name, (...args) => event.execute(...args));
    } else {
        client.on(event.name, (...args) => event.execute(...args));
    }
}

client.once('clientReady', () => {
    console.log('--------------------------------');
    console.log(`Bot conectado: ${client.user.tag}`);
    console.log(`Servidores: ${client.guilds.cache.size}`);
    console.log(`Comandos carregados: ${client.commands.size}`);
    console.log(`Eventos carregados: ${eventFiles.length}`);
    console.log('Banco de dados carregado.');
    console.log('Sistema iniciado com sucesso.');
    console.log('--------------------------------');
});

// Roteia botões persistentes dos painéis e comandos slash.
client.on('interactionCreate', async interaction => {
    try {
        if (interaction.isButton() && interaction.customId.startsWith('controlpanel:')) {
            const { executarBotao } = require('./utils/controlPanel');
            await executarBotao(interaction);
            return;
        }

        if (!interaction.isChatInputCommand()) return;

        const command = client.commands.get(interaction.commandName);
        if (!command) return;

        await command.execute(interaction);
    } catch (error) {
        console.error('[interactionCreate] Erro ao processar interação:', error);
        const msg = { content: 'Ocorreu um erro ao executar esta interação. Confira o console do bot.', flags: MessageFlags.Ephemeral };
        if (interaction.replied || interaction.deferred) {
            await interaction.followUp(msg).catch(() => undefined);
        } else {
            await interaction.reply(msg).catch(() => undefined);
        }
    }
});

client.login(process.env.DISCORD_TOKEN);