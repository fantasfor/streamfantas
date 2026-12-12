/**
 * O que o Durable Object do canal precisa de fora (tokens, Twitch, Firestore). Separado para os testes
 * montarem o mesmo conjunto com fakes.
 */
import { sendChat, getChatters, isFollower, streamStartedAt, streamViewers, channelInfo, userByLogin, followedAt } from './twitch.js';
import { makeViewersStore } from './viewers-store.js';
import { TWITCH_SEND_SCOPES, TWITCH_CHATTERS_SCOPES } from './realtime.js';

const FOLLOW_SCOPES = ['moderator:read:followers'];

export function makeCanalDeps({ env, store, tokens, fetchFn, now }) {
  const viewers = store ? makeViewersStore(store) : null;
  const notLinked = () => Object.assign(new Error('not_linked'), { code: 'not_linked' });

  async function twitchId(uid) {
    const user = store && (await store.get(`ovl_users/${uid}`));
    return user && user.twitch && user.twitch.id;
  }

  return {
    fetchFn,
    now,
    budget: Number(env.YT_DAILY_BUDGET) || 4000,
    azureVoices: Boolean(env.AZURE_SPEECH_KEY && env.AZURE_SPEECH_REGION), // 0.10.5: vozes com nome (Azure)
    youtubeToken: (uid) => {
      if (!tokens || !uid) throw notLinked();
      return tokens.getAccess(uid, 'youtube');
    },
    // resposta dos comandos de pontos no chat da Twitch (como o próprio streamer)
    async twitchSend(uid, text) {
      const id = await twitchId(uid);
      if (!tokens || !id || !(await tokens.hasScopes(uid, 'twitch', TWITCH_SEND_SCOPES))) return false;
      const r = await sendChat({ env, fetchFn, token: await tokens.getAccess(uid, 'twitch'), broadcasterId: id, text });
      return r.ok;
    },
    async twitchChatters(uid) {
      const id = await twitchId(uid);
      if (!tokens || !id || !(await tokens.hasScopes(uid, 'twitch', TWITCH_CHATTERS_SCOPES))) return [];
      return getChatters({ env, fetchFn, token: await tokens.getAccess(uid, 'twitch'), broadcasterId: id });
    },
    // sorteio "só seguidores": null = não deu para conferir (falta autorizar os alertas da Twitch)
    async twitchFollows(uid, userId) {
      const id = await twitchId(uid);
      if (!tokens || !id || !(await tokens.hasScopes(uid, 'twitch', FOLLOW_SCOPES))) return null;
      if (String(userId) === String(id)) return true;
      return isFollower({ env, fetchFn, token: await tokens.getAccess(uid, 'twitch'), broadcasterId: id, userId });
    },
    // ---- 0.7.0: comandos prontos (!uptime, !game, !title, !so, !followage, !accountage)
    async twitchStream(uid) {
      const id = await twitchId(uid);
      return id ? streamStartedAt({ env, fetchFn, broadcasterId: id }) : null;
    },
    async twitchChannel(uid) {
      const id = await twitchId(uid);
      return id ? channelInfo({ env, fetchFn, broadcasterId: id }) : null;
    },
    twitchUser: (login) => userByLogin({ env, fetchFn, login }),
    twitchChannelOf: (userId) => channelInfo({ env, fetchFn, broadcasterId: userId }),
    // '' = não segue; null = não deu para conferir (falta autorizar os alertas da Twitch)
    async twitchFollowedAt(uid, userId) {
      const id = await twitchId(uid);
      if (!tokens || !id || !(await tokens.hasScopes(uid, 'twitch', FOLLOW_SCOPES))) return null;
      return followedAt({ env, fetchFn, token: await tokens.getAccess(uid, 'twitch'), broadcasterId: id, userId });
    },
    // ---- 0.8.0: contador de espectadores e emotes de 7TV/BTTV/FFZ (precisam só do id do canal)
    async twitchViewers(uid) {
      const id = await twitchId(uid);
      return id ? streamViewers({ env, fetchFn, broadcasterId: id }) : null;
    },
    twitchBroadcasterId: (uid) => twitchId(uid),
    saveViewers: viewers ?(uid, rows) => viewers.save(uid, rows) : null,
    loadViewers: viewers ? (uid) => viewers.load(uid) : null,
  };
}
