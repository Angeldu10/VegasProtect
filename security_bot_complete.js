const Discord = require('discord.js');
const fs = require('fs');

const client = new Discord.Client({
  intents: [
    Discord.GatewayIntentBits.Guilds,
    Discord.GatewayIntentBits.GuildMessages,
    Discord.GatewayIntentBits.MessageContent,
    Discord.GatewayIntentBits.GuildMembers,
    Discord.GatewayIntentBits.GuildModeration
  ]
});

const PREFIX = '!';

// Configuration du bot
let config = {
  blacklist: [],
  warnings: {},
  tickets: {},
  automod: {
    enabled: true,
    maxMentions: 5,
    maxEmojis: 10,
    spamLimit: 5,
    bannedWords: [],
    linksBlocked: false,
    capsLimit: 70
  },
  ticketCategory: null,
  logChannel: null
};

// Charger la configuration
if (fs.existsSync('./config.json')) {
  config = JSON.parse(fs.readFileSync('./config.json', 'utf8'));
}

// Sauvegarder la configuration
function saveConfig() {
  fs.writeFileSync('./config.json', JSON.stringify(config, null, 2));
}

// Anti-spam tracker
const userMessages = new Map();
const userWarnings = new Map();

// ========== BOT PRÊT ==========
client.once('ready', () => {
  console.log(`✅ ${client.user.tag} est en ligne!`);
  console.log(`📊 Actif sur ${client.guilds.cache.size} serveur(s)`);
  client.user.setActivity('🛡️ Protection active', { type: Discord.ActivityType.Watching });
});

// ========== NOUVEAU MEMBRE ==========
client.on('guildMemberAdd', async (member) => {
  // Vérifier la blacklist
  if (config.blacklist.includes(member.id)) {
    try {
      await member.ban({ reason: '🚫 Utilisateur blacklisté' });
      logAction(member.guild, `🚫 Membre blacklisté auto-banni: ${member.user.tag}`, '#ff0000');
    } catch (error) {
      console.error('Erreur ban auto:', error);
    }
  } else {
    // Message de bienvenue avec règles
    try {
      const welcomeEmbed = new Discord.EmbedBuilder()
        .setColor('#00ff00')
        .setTitle(`👋 Bienvenue ${member.user.username}!`)
        .setDescription(`Bienvenue sur **${member.guild.name}**!\n\n✅ Merci de lire les règles\n🎫 Utilisez \`!ticket\` si besoin d'aide`)
        .setThumbnail(member.user.displayAvatarURL())
        .setTimestamp();
      
      await member.send({ embeds: [welcomeEmbed] }).catch(() => {});
    } catch (error) {
      console.error('Erreur message bienvenue:', error);
    }
  }
});

// ========== AUTO-MODÉRATION ==========
client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild) return;
  
  // Vérifier blacklist
  if (config.blacklist.includes(message.author.id)) {
    return message.delete().catch(console.error);
  }

  // Auto-modération (ne s'applique pas aux admins)
  if (config.automod.enabled && !message.member.permissions.has(Discord.PermissionFlagsBits.Administrator)) {
    
    // 1. Mentions excessives
    if (message.mentions.users.size > config.automod.maxMentions) {
      await message.delete().catch(console.error);
      await warnUser(message.member, 'Mentions excessives', message.channel);
      return;
    }

    // 2. Emojis excessifs
    const emojiCount = (message.content.match(/:\w+:/g) || []).length + 
                       (message.content.match(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu) || []).length;
    if (emojiCount > config.automod.maxEmojis) {
      await message.delete().catch(console.error);
      await warnUser(message.member, 'Emojis excessifs', message.channel);
      return;
    }

    // 3. CAPS excessifs
    const textOnly = message.content.replace(/[^a-zA-Z]/g, '');
    if (textOnly.length > 10) {
      const capsCount = (message.content.match(/[A-Z]/g) || []).length;
      const capsPercent = (capsCount / textOnly.length) * 100;
      if (capsPercent > config.automod.capsLimit) {
        await message.delete().catch(console.error);
        await warnUser(message.member, 'Trop de MAJUSCULES', message.channel);
        return;
      }
    }

    // 4. Liens bloqués
    if (config.automod.linksBlocked && (message.content.includes('http://') || message.content.includes('https://'))) {
      await message.delete().catch(console.error);
      await warnUser(message.member, 'Liens interdits', message.channel);
      return;
    }

    // 5. Mots interdits
    const lowerContent = message.content.toLowerCase();
    for (const word of config.automod.bannedWords) {
      if (lowerContent.includes(word.toLowerCase())) {
        await message.delete().catch(console.error);
        await warnUser(message.member, `Mot interdit: ${word}`, message.channel);
        return;
      }
    }

    // 6. Anti-spam
    if (!userMessages.has(message.author.id)) {
      userMessages.set(message.author.id, []);
    }
    
    const timestamps = userMessages.get(message.author.id);
    const now = Date.now();
    timestamps.push(now);
    
    const recent = timestamps.filter(t => now - t < 5000);
    userMessages.set(message.author.id, recent);
    
    if (recent.length > config.automod.spamLimit) {
      try {
        const messages = await message.channel.messages.fetch({ limit: 10 });
        const userMsgs = messages.filter(m => m.author.id === message.author.id);
        await message.channel.bulkDelete(userMsgs).catch(console.error);
        await warnUser(message.member, 'Spam détecté', message.channel);
        return;
      } catch (error) {
        console.error('Erreur anti-spam:', error);
      }
    }
  }

  if (!message.content.startsWith(PREFIX)) return;

  const args = message.content.slice(PREFIX.length).trim().split(/ +/);
  const command = args.shift().toLowerCase();

  // ========== COMMANDES ==========

  // !help / !aide
  if (command === 'help' || command === 'aide') {
    const embed = new Discord.EmbedBuilder()
      .setColor('#5865F2')
      .setTitle('🛡️ Bot de Sécurité - Commandes')
      .setDescription('Voici toutes les commandes disponibles:')
      .addFields(
        { 
          name: '📋 Général', 
          value: '`!help` - Affiche cette aide\n`!ping` - Vérifie la latence\n`!stats` - Statistiques du bot' 
        },
        { 
          name: '🎫 Système de Tickets', 
          value: '`!ticket [raison]` - Créer un ticket\n`!close` - Fermer le ticket actuel\n`!add @user` - Ajouter quelqu\'un au ticket\n`!setup-ticket` - Configurer (Admin)' 
        },
        { 
          name: '🚫 Blacklist', 
          value: '`!blacklist @user` - Ajouter à la blacklist\n`!unblacklist @user` - Retirer de la blacklist\n`!blacklist-list` - Voir la liste' 
        },
        { 
          name: '⚠️ Modération', 
          value: '`!warn @user [raison]` - Avertir un utilisateur\n`!warnings [@user]` - Voir les avertissements\n`!clearwarns @user` - Effacer les avertissements\n`!mute @user [durée]` - Mute temporaire\n`!unmute @user` - Démute\n`!kick @user [raison]` - Expulser\n`!ban @user [raison]` - Bannir\n`!unban <ID>` - Débannir' 
        },
        { 
          name: '🤖 Auto-Modération', 
          value: '`!automod` - Voir la config\n`!automod toggle` - Activer/désactiver\n`!addword <mot>` - Ajouter mot interdit\n`!removeword <mot>` - Retirer mot interdit\n`!links on/off` - Bloquer les liens' 
        },
        { 
          name: '🔧 Configuration', 
          value: '`!setlog #channel` - Définir le salon de logs\n`!config` - Voir toute la configuration' 
        }
      )
      .setFooter({ text: 'Les commandes de modération nécessitent des permissions' })
      .setTimestamp();
    
    return message.reply({ embeds: [embed] });
  }

  // !ping
  if (command === 'ping') {
    const sent = await message.reply('🏓 Calcul...');
    const latency = sent.createdTimestamp - message.createdTimestamp;
    return sent.edit(`🏓 Pong!\n⏱️ Latence: **${latency}ms**\n💓 API: **${Math.round(client.ws.ping)}ms**`);
  }

  // !stats
  if (command === 'stats') {
    const embed = new Discord.EmbedBuilder()
      .setColor('#00ff00')
      .setTitle('📊 Statistiques du Bot')
      .addFields(
        { name: '🖥️ Serveurs', value: `${client.guilds.cache.size}`, inline: true },
        { name: '👥 Utilisateurs', value: `${client.users.cache.size}`, inline: true },
        { name: '🚫 Blacklistés', value: `${config.blacklist.length}`, inline: true },
        { name: '⚠️ Avertissements', value: `${Object.keys(config.warnings).length}`, inline: true },
        { name: '🎫 Tickets ouverts', value: `${Object.keys(config.tickets).length}`, inline: true },
        { name: '⏱️ Uptime', value: formatUptime(client.uptime), inline: true }
      )
      .setTimestamp();
    
    return message.reply({ embeds: [embed] });
  }

  // ========== TICKETS ==========

  // !setup-ticket
  if (command === 'setup-ticket') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.Administrator)) {
      return message.reply('❌ Seuls les administrateurs peuvent utiliser cette commande!');
    }

    const embed = new Discord.EmbedBuilder()
      .setColor('#5865F2')
      .setTitle('🎫 Système de Support')
      .setDescription('Besoin d\'aide? Créez un ticket en cliquant sur le bouton ci-dessous.\n\nUn salon privé sera créé où vous pourrez discuter avec l\'équipe de modération.')
      .addFields(
        { name: '📝 Comment ça marche?', value: '1️⃣ Cliquez sur le bouton\n2️⃣ Expliquez votre problème\n3️⃣ Attendez une réponse du staff\n4️⃣ Le ticket sera fermé une fois résolu' }
      )
      .setFooter({ text: 'Merci de ne créer qu\'un seul ticket à la fois' })
      .setTimestamp();

    const button = new Discord.ButtonBuilder()
      .setCustomId('create_ticket')
      .setLabel('📩 Créer un Ticket')
      .setStyle(Discord.ButtonStyle.Primary)
      .setEmoji('🎫');

    const row = new Discord.ActionRowBuilder().addComponents(button);

    await message.channel.send({ embeds: [embed], components: [row] });
    return message.reply('✅ Panel de tickets configuré avec succès!');
  }

  // !ticket
  if (command === 'ticket') {
    const reason = args.join(' ') || 'Aucune raison spécifiée';
    return createTicket(message.member, message.guild, reason);
  }

  // !close
  if (command === 'close') {
    if (!message.channel.name.startsWith('ticket-')) {
      return message.reply('❌ Cette commande ne fonctionne que dans un ticket!');
    }

    const embed = new Discord.EmbedBuilder()
      .setColor('#ff0000')
      .setTitle('🔒 Fermeture du ticket')
      .setDescription('Voulez-vous vraiment fermer ce ticket?\nCette action est irréversible.');

    const confirm = new Discord.ButtonBuilder()
      .setCustomId('close_confirm')
      .setLabel('✅ Confirmer')
      .setStyle(Discord.ButtonStyle.Danger);

    const cancel = new Discord.ButtonBuilder()
      .setCustomId('close_cancel')
      .setLabel('❌ Annuler')
      .setStyle(Discord.ButtonStyle.Secondary);

    const row = new Discord.ActionRowBuilder().addComponents(confirm, cancel);

    return message.reply({ embeds: [embed], components: [row] });
  }

  // !add
  if (command === 'add') {
    if (!message.channel.name.startsWith('ticket-')) {
      return message.reply('❌ Cette commande ne fonctionne que dans un ticket!');
    }

    const user = message.mentions.members.first();
    if (!user) return message.reply('❌ Mentionnez un utilisateur à ajouter!');

    await message.channel.permissionOverwrites.create(user, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true
    });

    return message.reply(`✅ ${user} a été ajouté au ticket!`);
  }

  // ========== BLACKLIST ==========

  // !blacklist
  if (command === 'blacklist') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.BanMembers)) {
      return message.reply('❌ Permission insuffisante: `Bannir des membres`');
    }

    const user = message.mentions.users.first();
    if (!user) return message.reply('❌ Mentionnez un utilisateur!');

    if (user.id === message.author.id) {
      return message.reply('❌ Vous ne pouvez pas vous blacklister vous-même!');
    }

    if (config.blacklist.includes(user.id)) {
      return message.reply('⚠️ Cet utilisateur est déjà blacklisté!');
    }

    config.blacklist.push(user.id);
    saveConfig();
    
    logAction(message.guild, `🚫 ${user.tag} ajouté à la blacklist par ${message.author.tag}`, '#ff0000');
    return message.reply(`✅ **${user.tag}** a été ajouté à la blacklist!`);
  }

  // !unblacklist
  if (command === 'unblacklist') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.BanMembers)) {
      return message.reply('❌ Permission insuffisante: `Bannir des membres`');
    }

    const user = message.mentions.users.first();
    if (!user) return message.reply('❌ Mentionnez un utilisateur!');

    const index = config.blacklist.indexOf(user.id);
    if (index === -1) {
      return message.reply('⚠️ Cet utilisateur n\'est pas blacklisté!');
    }

    config.blacklist.splice(index, 1);
    saveConfig();
    
    logAction(message.guild, `✅ ${user.tag} retiré de la blacklist par ${message.author.tag}`, '#00ff00');
    return message.reply(`✅ **${user.tag}** a été retiré de la blacklist!`);
  }

  // !blacklist-list
  if (command === 'blacklist-list') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.BanMembers)) {
      return message.reply('❌ Permission insuffisante!');
    }

    if (config.blacklist.length === 0) {
      return message.reply('📋 La blacklist est vide.');
    }

    const list = config.blacklist.map((id, i) => `${i + 1}. <@${id}> (${id})`).join('\n');
    const embed = new Discord.EmbedBuilder()
      .setColor('#ff0000')
      .setTitle(`🚫 Blacklist (${config.blacklist.length})`)
      .setDescription(list.substring(0, 4096))
      .setTimestamp();
    
    return message.reply({ embeds: [embed] });
  }

  // ========== MODÉRATION ==========

  // !warn
  if (command === 'warn') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.ModerateMembers)) {
      return message.reply('❌ Permission insuffisante: `Modérer des membres`');
    }

    const user = message.mentions.members.first();
    if (!user) return message.reply('❌ Mentionnez un utilisateur!');

    if (user.id === message.author.id) {
      return message.reply('❌ Vous ne pouvez pas vous avertir vous-même!');
    }

    const reason = args.slice(1).join(' ') || 'Aucune raison spécifiée';
    await warnUser(user, reason, message.channel, message.author);
  }

  // !warnings
  if (command === 'warnings' || command === 'warns') {
    const user = message.mentions.users.first() || message.author;
    const warnings = config.warnings[user.id] || [];

    if (warnings.length === 0) {
      return message.reply(`✅ **${user.tag}** n'a aucun avertissement.`);
    }

    const embed = new Discord.EmbedBuilder()
      .setColor('#ffaa00')
      .setTitle(`⚠️ Avertissements de ${user.tag}`)
      .setDescription(warnings.map((w, i) => 
        `**${i + 1}.** ${w.reason}\n└ Par: <@${w.moderator}> • <t:${Math.floor(w.timestamp / 1000)}:R>`
      ).join('\n\n'))
      .setFooter({ text: `Total: ${warnings.length} avertissement(s)` })
      .setTimestamp();
    
    return message.reply({ embeds: [embed] });
  }

  // !clearwarns
  if (command === 'clearwarns') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.ModerateMembers)) {
      return message.reply('❌ Permission insuffisante!');
    }

    const user = message.mentions.users.first();
    if (!user) return message.reply('❌ Mentionnez un utilisateur!');

    config.warnings[user.id] = [];
    saveConfig();
    
    logAction(message.guild, `🧹 Avertissements de ${user.tag} effacés par ${message.author.tag}`, '#00ff00');
    return message.reply(`✅ Tous les avertissements de **${user.tag}** ont été effacés.`);
  }

  // !mute
  if (command === 'mute') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.ModerateMembers)) {
      return message.reply('❌ Permission insuffisante!');
    }

    const member = message.mentions.members.first();
    if (!member) return message.reply('❌ Mentionnez un utilisateur!');

    const duration = args[1] || '10m';
    const reason = args.slice(2).join(' ') || 'Aucune raison';

    const time = parseDuration(duration);
    if (!time) return message.reply('❌ Durée invalide! Exemples: `10m`, `1h`, `1d`');

    try {
      await member.timeout(time, reason);
      logAction(message.guild, `🔇 ${member.user.tag} mute pour ${duration} par ${message.author.tag}\nRaison: ${reason}`, '#ff9900');
      return message.reply(`✅ **${member.user.tag}** a été mute pour **${duration}**\nRaison: ${reason}`);
    } catch (error) {
      return message.reply('❌ Impossible de mute cet utilisateur.');
    }
  }

  // !unmute
  if (command === 'unmute') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.ModerateMembers)) {
      return message.reply('❌ Permission insuffisante!');
    }

    const member = message.mentions.members.first();
    if (!member) return message.reply('❌ Mentionnez un utilisateur!');

    try {
      await member.timeout(null);
      logAction(message.guild, `🔊 ${member.user.tag} démute par ${message.author.tag}`, '#00ff00');
      return message.reply(`✅ **${member.user.tag}** a été démute.`);
    } catch (error) {
      return message.reply('❌ Impossible de démute cet utilisateur.');
    }
  }

  // !kick
  if (command === 'kick') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.KickMembers)) {
      return message.reply('❌ Permission insuffisante: `Expulser des membres`');
    }

    const member = message.mentions.members.first();
    if (!member) return message.reply('❌ Mentionnez un utilisateur!');

    const reason = args.slice(1).join(' ') || 'Aucune raison';
    
    try {
      await member.kick(reason);
      logAction(message.guild, `👢 ${member.user.tag} expulsé par ${message.author.tag}\nRaison: ${reason}`, '#ff6600');
      return message.reply(`✅ **${member.user.tag}** a été expulsé.\nRaison: ${reason}`);
    } catch (error) {
      return message.reply('❌ Impossible d\'expulser cet utilisateur.');
    }
  }

  // !ban
  if (command === 'ban') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.BanMembers)) {
      return message.reply('❌ Permission insuffisante: `Bannir des membres`');
    }

    const member = message.mentions.members.first();
    if (!member) return message.reply('❌ Mentionnez un utilisateur!');

    const reason = args.slice(1).join(' ') || 'Aucune raison';
    
    try {
      await member.ban({ reason });
      logAction(message.guild, `🔨 ${member.user.tag} banni par ${message.author.tag}\nRaison: ${reason}`, '#ff0000');
      return message.reply(`✅ **${member.user.tag}** a été banni.\nRaison: ${reason}`);
    } catch (error) {
      return message.reply('❌ Impossible de bannir cet utilisateur.');
    }
  }

  // !unban
  if (command === 'unban') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.BanMembers)) {
      return message.reply('❌ Permission insuffisante!');
    }

    const userId = args[0];
    if (!userId) return message.reply('❌ Spécifiez l\'ID de l\'utilisateur!');

    try {
      await message.guild.members.unban(userId);
      logAction(message.guild, `✅ Utilisateur ${userId} débanni par ${message.author.tag}`, '#00ff00');
      return message.reply(`✅ Utilisateur **${userId}** a été débanni.`);
    } catch (error) {
      return message.reply('❌ Impossible de débannir cet utilisateur.');
    }
  }

  // ========== AUTO-MODÉRATION ==========

  // !automod
  if (command === 'automod') {
    if (args[0] === 'toggle' && message.member.permissions.has(Discord.PermissionFlagsBits.Administrator)) {
      config.automod.enabled = !config.automod.enabled;
      saveConfig();
      return message.reply(`✅ Auto-modération ${config.automod.enabled ? '**activée**' : '**désactivée**'}!`);
    }

    const embed = new Discord.EmbedBuilder()
      .setColor(config.automod.enabled ? '#00ff00' : '#ff0000')
      .setTitle('🤖 Configuration Auto-Modération')
      .addFields(
        { name: '📊 Statut', value: config.automod.enabled ? '✅ Activé' : '❌ Désactivé', inline: true },
        { name: '👥 Mentions max', value: config.automod.maxMentions.toString(), inline: true },
        { name: '😀 Emojis max', value: config.automod.maxEmojis.toString(), inline: true },
        { name: '💬 Spam (msg/5s)', value: config.automod.spamLimit.toString(), inline: true },
        { name: '🔗 Liens', value: config.automod.linksBlocked ? '🚫 Bloqués' : '✅ Autorisés', inline: true },
        { name: '📢 CAPS max', value: config.automod.capsLimit + '%', inline: true },
        { name: '🚫 Mots interdits', value: config.automod.bannedWords.length > 0 ? config.automod.bannedWords.join(', ') : 'Aucun' }
      )
      .setFooter({ text: 'Utilisez !automod toggle pour activer/désactiver' })
      .setTimestamp();

    return message.reply({ embeds: [embed] });
  }

  // !addword
  if (command === 'addword') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.Administrator)) {
      return message.reply('❌ Seuls les administrateurs peuvent utiliser cette commande!');
    }

    const word = args.join(' ').toLowerCase();
    if (!word) return message.reply('❌ Spécifiez un mot à ajouter!');

    if (config.automod.bannedWords.includes(word)) {
      return message.reply('⚠️ Ce mot est déjà dans la liste!');
    }

    config.automod.bannedWords.push(word);
    saveConfig();
    return message.reply(`✅ Mot interdit ajouté: **${word}**`);
  }

  // !removeword
  if (command === 'removeword') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.Administrator)) {
      return message.reply('❌ Seuls les administrateurs peuvent utiliser cette commande!');
    }

    const word = args.join(' ').toLowerCase();
    const index = config.automod.bannedWords.indexOf(word);
    
    if (index === -1) {
      return message.reply('⚠️ Ce mot n\'est pas dans la liste!');
    }

    config.automod.bannedWords.splice(index, 1);
    saveConfig();
    return message.reply(`✅ Mot retiré: **${word}**`);
  }

  // !links
  if (command === 'links') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.Administrator)) {
      return message.reply('❌ Seuls les administrateurs peuvent utiliser cette commande!');
    }

    if (args[0] === 'on') {
      config.automod.linksBlocked = true;
      saveConfig();
      return message.reply('✅ Blocage des liens **activé**!');
    } else if (args[0] === 'off') {
      config.automod.linksBlocked = false;
      saveConfig();
      return message.reply('✅ Blocage des liens **désactivé**!');
    }

    return message.reply(`🔗 Blocage des liens: ${config.automod.linksBlocked ? '**Activé**' : '**Désactivé**'}\nUtilisez \`!links on\` ou \`!links off\``);
  }

  // ========== CONFIGURATION ==========

  // !setlog
  if (command === 'setlog') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.Administrator)) {
      return message.reply('❌ Seuls les administrateurs peuvent utiliser cette commande!');
    }

    const channel = message.mentions.channels.first();
    if (!channel) return message.reply('❌ Mentionnez un salon!');

    config.logChannel = channel.id;
    saveConfig();
    return message.reply(`✅ Salon de logs défini sur ${channel}`);
  }

  // !config
  if (command === 'config') {
    if (!message.member.permissions.has(Discord.PermissionFlagsBits.Administrator)) {
      return message.reply('❌ Seuls les administrateurs peuvent voir la configuration!');
    }

    const embed =