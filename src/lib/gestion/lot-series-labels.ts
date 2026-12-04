import type { Dict } from "@/lib/i18n";
import type { LotSeriesLabels } from "@/components/gestion/LotSeries";

/** The words of the series form, the same in the wizard and in a building's dialog. */
export function lotSeriesLabels(d: Dict): LotSeriesLabels {
  return {
    prefix: d.volume.seriesPrefix,
    prefixHint: d.volume.seriesPrefixHint,
    kind: d.biens.wizUnitKind,
    kinds: {
      dwelling: d.bien.lotKindApartment,
      commercial: d.bien.lotKindCommercial,
      office: d.bien.lotKindOffice,
      parking: d.bien.lotKindParking,
      cellar: d.bien.lotKindCellar,
      other: d.bien.lotKindOther,
    },
    byFloor: d.volume.seriesByFloor,
    floorFrom: d.volume.seriesFloorFrom,
    floorTo: d.volume.seriesFloorTo,
    perFloor: d.volume.seriesPerFloor,
    start: d.volume.seriesStart,
    count: d.volume.seriesCount,
    floor: d.biens.wizFloor,
    area: d.biens.wizSurface,
    previewOne: d.volume.seriesPreviewOne,
    previewMany: d.volume.seriesPreviewMany,
    skippedOne: d.volume.seriesSkippedOne,
    skippedMany: d.volume.seriesSkippedMany,
    tooMany: d.volume.seriesTooMany,
    incomplete: d.volume.seriesIncomplete,
  };
}
