import Feather from '@expo/vector-icons/Feather';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { type VideoPlayer } from 'expo-video';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import PuxaEngine from '../../modules/puxa-engine';
import { toUri } from '../editor/media';
import { DEFAULT_SOUND, MAX_SOUND, MIN_SOUND, type StickerKind } from '../stickers/sticker';
import { linkSound, pickDeviceSound, type PickedSound } from '../stickers/sound';
import { control, type Palette, radius, space, tabular, text, usePalette } from '../theme';
import { Button } from './Button';
import { Field } from './Field';
import { Reveal } from './SheetParts';
import { Segmented } from './Segmented';
import { Trimmer } from './Trimmer';
import { IconButton } from './ui';

/** Som da figurinha: nenhum, o do próprio vídeo, ou outro áudio (link ou celular) no lugar dele. */
export type SoundMode = 'none' | 'video' | 'other';
export type SoundState = {
  mode: SoundMode;
  /** O áudio escolhido no lugar do som do vídeo. */
  other: PickedSound | null;
  /** Trecho do som. No som do vídeo da animada, segue o trecho da animação (este fica de lado). */
  start: number;
  end: number;
};

export const NO_SOUND: SoundState = { mode: 'none', other: null, start: 0, end: DEFAULT_SOUND };

const seconds = (v: number) => `${v.toFixed(1).replace('.', ',')} s`;
const clampT = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// O player vem do painel de envio: estes ajudantes mexem nele fora da renderização
const rest = (p: VideoPlayer, at: number) => {
  p.pause();
  p.muted = true;
  p.currentTime = at;
};
const sound = (p: VideoPlayer, from: number) => {
  p.muted = false;
  p.currentTime = from;
  p.play();
};

type Props = {
  kind: StickerKind;
  value: SoundState;
  onChange: (s: SoundState) => void;
  /** O vídeo tem som (foto e vídeo mudo não têm). */
  videoHasSound: boolean;
  /** Duração do vídeo e tira de quadros, para o trecho do som do vídeo na parada. */
  videoDuration: number;
  filmstrip: string[];
  /** Animada: o trecho da animação (o som do vídeo toca junto com ele). */
  range: { start: number; end: number };
  /** Parada: o quadro escolhido (o som do vídeo começa nele). */
  at: number;
  player: VideoPlayer | null;
  onError: (message: string) => void;
};

/**
 * Cartão "Som" do editor de figurinha. O WhatsApp toca até 10 s de som na figurinha; aqui dá para
 * usar o som do próprio vídeo ou trocar por outro áudio (de um link ou do celular) e escolher o
 * trecho. A prévia toca o trecho em repetição.
 */
export function StickerSound({ kind, value, onChange, videoHasSound, videoDuration, filmstrip, range, at, player, onError }: Props) {
  const c = usePalette();
  const s = useMemo(() => makeStyles(c), [c]);
  const [linking, setLinking] = useState(false);
  const [link, setLink] = useState('');
  const [fetching, setFetching] = useState<{ fraction: number | null } | null>(null);
  // Forma de onda do áudio escolhido (guardada com o caminho, para não valer para outro arquivo)
  const [wave, setWave] = useState<{ path: string; peaks: number[] } | null>(null);
  const other = value.other;
  const synced = value.mode === 'video' && kind === 'animated';
  const base = value.mode === 'other' ? (other?.duration ?? 0) : videoDuration;
  const length = synced ? range.end - range.start : value.end - value.start;

  // Prévia do outro áudio: um player só dele, que repete o trecho
  const audio = useAudioPlayer(value.mode === 'other' && other ? { uri: toUri(other.path) } : null, { updateInterval: 80 });
  const status = useAudioPlayerStatus(audio);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const playing = value.mode === 'other' ? status.playing : videoPlaying;
  const live = useRef({ value, at });
  useEffect(() => {
    live.current = { value, at };
  });

  const peaks = other && wave?.path === other.path ? wave.peaks : null;
  useEffect(() => {
    if (value.mode !== 'other' || !other) return;
    let alive = true;
    const path = other.path;
    PuxaEngine.waveform(path, 300)
      .then((p) => alive && setWave({ path, peaks: p }))
      .catch(() => alive && setWave({ path, peaks: [] }));
    return () => {
      alive = false;
    };
  }, [value.mode, other]);

  // O outro áudio repete o trecho enquanto toca
  useEffect(() => {
    if (value.mode !== 'other' || !status.playing) return;
    if (status.currentTime >= value.end || status.currentTime < value.start - 0.3) audio.seekTo(value.start).catch(() => {});
  }, [audio, status.currentTime, status.playing, value.end, value.mode, value.start]);

  // Som do vídeo na parada: toca o trecho uma vez e volta ao quadro escolhido
  const stopVideo = () => {
    setVideoPlaying(false);
    if (player) rest(player, live.current.at);
  };
  useEffect(() => {
    if (!player || !videoPlaying) return;
    const sub = player.addListener('timeUpdate', ({ currentTime }) => {
      if (currentTime < live.current.value.end) return;
      setVideoPlaying(false);
      rest(player, live.current.at);
    });
    return () => sub.remove();
  }, [player, videoPlaying]);

  // Trocar de som (ou sair do cartão) para a prévia
  useEffect(() => {
    return () => audio.pause();
  }, [audio]);

  const set = (p: Partial<SoundState>) => onChange({ ...value, ...p });

  const pickMode = (mode: SoundMode) => {
    if (playing) togglePlay();
    if (mode === 'video') {
      const start = clampT(at, 0, Math.max(0, videoDuration - MIN_SOUND));
      set({ mode, start, end: Math.min(videoDuration, start + DEFAULT_SOUND) });
      return;
    }
    if (mode === 'other' && other) {
      set({ mode, start: 0, end: Math.min(other.duration, wanted()) });
      return;
    }
    set({ mode });
  };

  /** Tamanho inicial do trecho: o da animação (até 10 s) ou uns segundos na parada. */
  const wanted = () => Math.min(MAX_SOUND, kind === 'animated' ? Math.max(MIN_SOUND, range.end - range.start) : DEFAULT_SOUND);

  const choose = (picked: PickedSound) => {
    setLinking(false);
    setLink('');
    onChange({ mode: 'other', other: picked, start: 0, end: Math.min(picked.duration || wanted(), wanted()) });
  };

  const fromDevice = async () => {
    try {
      const p = await pickDeviceSound();
      if (p) choose(p);
    } catch (e) {
      onError((e as Error).message);
    }
  };

  const fromLink = async () => {
    if (!link.trim() || fetching) return;
    setFetching({ fraction: null });
    try {
      choose(await linkSound(link, (fraction) => setFetching({ fraction })));
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setFetching(null);
    }
  };

  const togglePlay = () => {
    Haptics.selectionAsync().catch(() => {});
    if (value.mode === 'other') {
      if (status.playing) audio.pause();
      else audio.seekTo(value.start).then(() => audio.play()).catch(() => audio.play());
      return;
    }
    if (!player) return;
    if (videoPlaying) {
      stopVideo();
      return;
    }
    sound(player, value.start);
    setVideoPlaying(true);
  };

  const badge = value.mode === 'none' ? 'Sem som' : value.mode === 'other' && !other ? 'Escolha o áudio' : `${seconds(length)} de ${MAX_SOUND} s`;
  const options = [
    { value: 'none' as const, label: 'Sem som' },
    { value: 'video' as const, label: 'Do vídeo', disabled: !videoHasSound },
    { value: 'other' as const, label: 'Outro áudio' },
  ];
  const trimmable = (value.mode === 'video' && kind === 'still') || (value.mode === 'other' && other);
  const playhead = playing ? (value.mode === 'other' ? status.currentTime : null) : null;

  return (
    <View style={s.card}>
      <View style={s.head}>
        <Text style={s.title}>Som</Text>
        <Text style={s.badge}>{badge}</Text>
      </View>
      <View style={s.pad}>
        <Segmented options={options} value={value.mode} onChange={pickMode} accessibilityLabel="Som da figurinha" size="sm" />
      </View>

      {synced ? <Text style={[s.note, s.pad]}>O som acompanha o trecho da animação e toca na prévia.</Text> : null}

      {value.mode === 'other' ? (
        <Reveal>
          <View style={s.pad}>
            {other ? (
              <View style={s.picked}>
                <View style={s.pickedIcon}>
                  <Feather name="music" size={16} color={c.accentInk} />
                </View>
                <Text style={s.pickedName} numberOfLines={1}>
                  {other.name}
                </Text>
                <Button tone="neutral" size="sm" label="Trocar" onPress={() => set({ other: null })} />
              </View>
            ) : linking ? (
              <View style={s.linkBox}>
                <Field
                  label="Link do vídeo ou da música"
                  value={link}
                  onChangeText={setLink}
                  placeholder="youtube.com, instagram.com ou x.com"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  returnKeyType="go"
                  onSubmitEditing={fromLink}
                  hint={fetching ? (fetching.fraction != null ? `Baixando o áudio… ${Math.round(fetching.fraction * 100)}%` : 'Lendo o link…') : 'O áudio entra no lugar do som do vídeo.'}
                />
                <View style={s.row}>
                  <Button tone="neutral" size="md" label="Cancelar" onPress={() => setLinking(false)} style={s.half} disabled={!!fetching} />
                  <Button tone="accent" size="md" label="Usar o áudio" busy={!!fetching} disabled={!link.trim()} onPress={fromLink} style={s.half} />
                </View>
              </View>
            ) : (
              <View style={s.row}>
                <Button tone="soft" size="md" icon="smartphone" label="Do celular" onPress={fromDevice} style={s.half} />
                <Button tone="soft" size="md" icon="link" label="De um link" onPress={() => setLinking(true)} style={s.half} />
              </View>
            )}
          </View>
        </Reveal>
      ) : null}

      {trimmable ? (
        <View style={s.trim}>
          <Trimmer
            peaks={value.mode === 'other' ? peaks : null}
            filmstrip={value.mode === 'video' ? filmstrip : undefined}
            duration={Math.max(MIN_SOUND, base)}
            start={value.start}
            end={value.end}
            maxLength={MAX_SOUND}
            onChange={(a, b) => set({ start: a, end: b })}
            playhead={playhead}
            onScrubStart={() => {
              if (value.mode === 'other') audio.pause();
              else if (videoPlaying) stopVideo();
            }}
          />
          <View style={[s.row, s.pad]}>
            <IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Parar o som' : 'Ouvir o som'} onPress={togglePlay} />
            <Text style={s.note}>{playing ? 'Tocando o trecho…' : 'Arraste as alças para escolher até 10 s.'}</Text>
          </View>
        </View>
      ) : null}

      {value.mode !== 'none' ? <Text style={[s.note, s.pad]}>O pacote do WhatsApp ainda vai sem som. “Com som no WhatsApp” leva a imagem e o som para o criador de figurinhas dele.</Text> : null}
    </View>
  );
}

const makeStyles = (c: Palette) =>
  StyleSheet.create({
    card: { paddingVertical: space[3], borderRadius: radius.lg, backgroundColor: c.sunken, gap: space[3] },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space[4] },
    title: { ...text.overline, color: c.muted },
    badge: { ...text.captionBold, ...tabular, color: c.accentInk },
    pad: { paddingHorizontal: space[3] },
    note: { ...text.caption, color: c.muted, flex: 1 },
    row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
    half: { flex: 1 },
    trim: { gap: space[3] },
    linkBox: { gap: space[3] },
    picked: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: control.md },
    pickedIcon: { width: control.sm, height: control.sm, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentSoft },
    pickedName: { ...text.bodyBold, color: c.ink, flex: 1, minWidth: 0 },
  });
