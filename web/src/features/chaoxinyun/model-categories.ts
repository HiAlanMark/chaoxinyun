import type { TFunction } from 'i18next'
import {
  AudioLines,
  Grid2x2,
  ImageIcon,
  MessageSquareText,
  Network,
  Video,
} from 'lucide-react'

export function modelCategories(t: TFunction) {
  return [
    { key: 'all', label: t('All models'), icon: Grid2x2 },
    { key: 'chat', label: t('Language models'), icon: MessageSquareText },
    { key: 'image', label: t('Image generation'), icon: ImageIcon },
    { key: 'video', label: t('Video generation'), icon: Video },
    { key: 'embedding', label: t('Embeddings'), icon: Network },
    { key: 'audio', label: t('Speech and audio'), icon: AudioLines },
  ] as const
}
