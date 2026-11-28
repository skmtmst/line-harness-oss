import EnvironmentFeatureGate from '@/components/shared/environment-feature-gate'
import StyleGate from '@/components/shared/style-gate'

/* 飲食店の画面は、環境の旗に加えて店のスタイルでも門を掛ける（統括の店舗追加・規約・組織は除く）。 */
export default function RestaurantTestLayout({ children }: { children: React.ReactNode }) {
  return <StyleGate><EnvironmentFeatureGate feature="飲食店向けの機能">{children}</EnvironmentFeatureGate></StyleGate>
}
