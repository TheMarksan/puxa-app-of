import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import PuxaEngine from '../../modules/puxa-engine';
import { gutter, type Palette, radius, space, tabular, text, usePalette } from '../theme';
import { Button } from './Button';
import { Sheet } from './music/Sheet';

export type SavedSound = { name: string; image: string; audio: string; animated: boolean };

/**
 * Depois de salvar a imagem e o som no celular: o passo a passo para virar figurinha com som no
 * criador do WhatsApp (o kit de pacotes ainda não leva som de outros apps) e o botão que abre o
 * WhatsApp.
 */
export function SoundGuide({ saved, onClose, onError }: { saved: SavedSound | null; onClose: () => void; onError: (message: string) => void }) {
  const c = usePalette();
  const s = useMemo(() => makeStyles(c), [c]);
  const steps = saved
    ? [
        'No WhatsApp, abra a conversa e toque no ícone de figurinhas.',
        `Toque em Criar e escolha a imagem “${saved.name}” na galeria.`,
        `Na edição, toque na onda sonora, escolha um arquivo de áudio e pegue “${saved.name}”.`,
        'Ajuste o trecho se quiser e envie. O som toca quando tocarem na figurinha.',
      ]
    : [];
  const open = () => {
    try {
      PuxaEngine.openWhatsApp();
      onClose();
    } catch (e) {
      onError((e as Error).message);
    }
  };
  return (
    <Sheet visible={!!saved} onClose={onClose} label="Figurinha com som no WhatsApp">
      {saved ? (
        <ScrollView contentContainerStyle={s.body} bounces={false}>
          <Text style={s.title}>Figurinha com som</Text>
          <Text style={s.lead}>
            A imagem está em {saved.image} e o som em {saved.audio}, os dois com o nome “{saved.name}”.
          </Text>
          <View style={s.steps}>
            {steps.map((t, i) => (
              <View key={i} style={s.step}>
                <View style={s.num}>
                  <Text style={s.numText}>{i + 1}</Text>
                </View>
                <Text style={s.stepText}>{t}</Text>
              </View>
            ))}
          </View>
          <Text style={s.note}>
            {saved.animated ? 'O criador do WhatsApp usa uma imagem: a animada vai com o primeiro quadro. ' : ''}
            O WhatsApp está liberando a figurinha com som aos poucos; se a onda sonora não aparecer, atualize o WhatsApp.
          </Text>
          <Button whatsapp label="Abrir o WhatsApp" onPress={open} />
          <Button tone="ghost" size="md" label="Agora não" onPress={onClose} />
        </ScrollView>
      ) : null}
    </Sheet>
  );
}

const makeStyles = (c: Palette) =>
  StyleSheet.create({
    body: { paddingHorizontal: gutter, paddingBottom: space[2], gap: space[4] },
    title: { ...text.title, color: c.ink },
    lead: { ...text.body, color: c.muted },
    steps: { gap: space[3] },
    step: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
    num: { width: 24, height: 24, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentSoft },
    numText: { ...text.captionBold, ...tabular, color: c.accentInk },
    stepText: { ...text.body, color: c.ink, flex: 1 },
    note: { ...text.caption, color: c.muted },
  });
