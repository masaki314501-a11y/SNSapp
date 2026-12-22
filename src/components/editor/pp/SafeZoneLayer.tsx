import { SAFE_ZONES } from "@/lib/editSteps/checklist";

/**
 * プレビューに重ねるセーフゾーン(SNSのボタンや説明文に隠れる所。工程10の確かめと同じ値 SAFE_ZONES.tiktok)。
 * 隠れる所を薄い赤で塗る。さわっても下の物に届くよう、pointer-events は切る。
 */
export const SafeZoneLayer: React.FC = () => {
  const zone = SAFE_ZONES.tiktok;
  const parts = [
    { left: 0, top: 0, width: 100, height: zone.top },
    { left: 0, top: zone.bottom, width: 100, height: 100 - zone.bottom },
    { left: 0, top: zone.top, width: zone.left, height: zone.bottom - zone.top },
    { left: zone.right, top: zone.top, width: 100 - zone.right, height: zone.bottom - zone.top },
  ];
  return (
    <div className="pp-safe" aria-hidden>
      {parts.map((part, index) => (
        <i key={index} style={{ left: `${part.left}%`, top: `${part.top}%`, width: `${part.width}%`, height: `${part.height}%` }} />
      ))}
      <span>{zone.label}のセーフゾーン</span>
    </div>
  );
};
