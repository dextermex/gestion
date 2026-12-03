import type { Dict } from "@/lib/i18n";
import { fmt } from "@/lib/i18n/config";
import type { LotGridLabels } from "@/components/gestion/LotGrid";

/** The words of a building's Lots tab, from the dictionary: the page and the grid's own test read the same ones. */
export function lotGridLabels(d: Dict, lots: number): LotGridLabels {
  return {
    title: fmt(d.bien.lotsTitle, { n: lots }),
    filters: {
      all: d.bien.lotFilterAll,
      apartments: d.bien.lotFilterApartments,
      commercial: d.bien.lotFilterCommercial,
      parking: d.bien.lotFilterParking,
      other: d.bien.lotFilterOther,
    },
    viewAria: d.bien.viewAria,
    viewGrid: d.bien.viewGrid,
    viewList: d.bien.viewList,
    search: d.bien.searchLots,
    noMatch: d.bien.noLotMatch,
    vacant: d.biens.vacantLabel,
    colLot: d.bien.colLot,
    colTenant: d.bien.colTenant,
    colRent: d.bien.colRent,
    colStatus: d.bien.colStatus,
    open: d.bien.openLot,
    none: d.common.none,
    stateAria: d.volume.lotStateAria,
    states: { all: d.volume.lotStateAll, let: d.volume.lotStateLet, vacant: d.volume.lotStateVacant, behind: d.volume.lotStateBehind, draft: d.volume.lotStateDraft },
    sortAria: d.volume.sortAria,
    sorts: { etage: d.volume.lotSortFloor, nom: d.volume.lotSortLabel, loyer: d.volume.lotSortRent, retard: d.volume.lotSortOwed, surface: d.volume.lotSortArea },
    byFloor: d.volume.byFloor,
    floorHead: d.volume.floorHead,
    noFloor: d.volume.noFloor,
    letOne: d.biens.occupiedOneN,
    letMany: d.biens.occupiedManyN,
    vacantOne: d.biens.vacantOneN,
    vacantMany: d.biens.vacantManyN,
    countShown: d.volume.lotsShown,
    lotOne: d.biens.lotOne,
    lotMany: d.biens.lotMany,
    sqm: d.biens.sqm,
    perMonth: d.biens.perMonth,
    owed: d.volume.owedSum,
    more: d.volume.moreLots,
    reset: d.common.resetFilters,
  };
}
