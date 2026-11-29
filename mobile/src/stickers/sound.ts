import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import PuxaEngine, { type StickerItem } from '../../modules/puxa-engine';
import { awaitJob, toPath } from '../editor/media';
import { newId } from '../editor/timeline';
import { audioPlan } from '../playlist/links';
import { itemInfo, resolveLink } from '../sources';

/**
 * Áudio que entra no lugar do som do vídeo na figurinha: um arquivo do celular ou o áudio de um
 * link (YouTube, Instagram, X). O trecho de até 10 s é escolhido depois, no editor.
 */
export type PickedSound = { path: string; name: string; duration: number };

const dir = () => new Directory(Paths.cache, 'puxa', 'sons');

/** Abre o seletor de arquivos do celular, só com áudios. null quando a pessoa desiste. */
export async function pickDeviceSound(): Promise<PickedSound | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true, multiple: false });
  if (r.canceled || !r.assets?.length) return null;
  const a = r.assets[0];
  const name = a.name.replace(/\.[^.]+$/, '') || 'Áudio do celular';
  let path = a.uri;
  if (Platform.OS !== 'web') {
    const d = dir();
    if (!d.exists) d.create({ intermediates: true, idempotent: true });
    const ext = (a.name.split('.').pop() || 'm4a').toLowerCase();
    const copy = new File(d, `${newId('som')}.${ext.length > 4 ? 'bin' : ext}`);
    await new File(a.uri).copy(copy);
    path = toPath(copy.uri);
  }
  const probe = await PuxaEngine.probe(path);
  if (!probe.hasAudio) throw new Error('Esse arquivo não tem som. Escolha outro.');
  return { path, name, duration: probe.duration };
}

/** Baixa o áudio de um link (o mesmo caminho das músicas da playlist) e devolve o arquivo. */
export async function linkSound(text: string, onProgress?: (fraction: number | null) => void): Promise<PickedSound> {
  const r = await resolveLink(text.trim());
  let info;
  if (r.type === 'youtube') info = r.info;
  else if (r.type === 'post') {
    const post = r.post;
    const i = post.items.findIndex((x, k) => k >= post.initial && x.kind === 'video');
    const at = i >= 0 ? i : post.items.findIndex((x) => x.kind === 'video');
    if (at < 0) throw new Error('Esse post só tem foto. Cole o link de um vídeo.');
    info = itemInfo(post, at);
  } else throw new Error('Isso é um perfil. Cole o link de um vídeo.');
  const plan = audioPlan(info);
  if (!plan) throw new Error('Esse link não tem áudio para a figurinha.');
  const jobId = newId('som');
  const done = awaitJob(jobId, (e) => onProgress?.(e.stage === 'downloading' && e.total > 0 ? e.downloaded / e.total : null));
  if (plan.kind === 'direct') await PuxaEngine.startUrlDownload(jobId, plan.url, info.headers ?? {}, 'm4a', info.title, false);
  else await PuxaEngine.startDownload(jobId, info.id, plan.optionId, false);
  const file = await done;
  return { path: file.path, name: info.title || 'Áudio do link', duration: file.duration || info.duration };
}

/**
 * Leva a figurinha com som para perto do WhatsApp: a imagem vai para a galeria e o som para
 * Música, com o mesmo nome. O kit de pacotes do WhatsApp ainda não aceita som de outros apps,
 * então é no criador de figurinhas do WhatsApp que os dois viram a figurinha com som.
 */
export async function saveSoundSticker(st: Pick<StickerItem, 'path' | 'poster' | 'label' | 'audio'>): Promise<{ image: string; audio: string; name: string }> {
  if (!st.audio) throw new Error('Essa figurinha não tem som.');
  return PuxaEngine.stickerSoundSave(st.poster ?? st.path, st.audio, st.label || 'com som');
}
