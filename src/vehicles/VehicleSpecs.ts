import type { VehicleClassId } from '../config/assets';

export interface VehicleSpec {
  id: VehicleClassId;
  label: string;
  subtitle: string;
  mass: number;
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  wheelWidth: number;
  wheelBaseHalf: number;
  trackHalf: number;
  suspensionRest: number;
  suspensionStiffness: number;
  suspensionDamping: number;
  maxSteerRad: number;
  engineForce: number;
  brakeForce: number;
  maxSpeedKmh: number;
  frictionSlipFront: number;
  frictionSlipRear: number;
  driftSlipRear: number;
  primaryColor: string;
  secondaryColor: string;
  isPolice: boolean;
}

export const VEHICLE_SPECS: Record<VehicleClassId, VehicleSpec> = {
  compact: {
    id: 'compact',
    label: 'Börde Compact',
    subtitle: 'Wendig für Altstadt & Stadtfeld',
    mass: 1180,
    length: 4.05,
    width: 1.82,
    height: 1.44,
    wheelRadius: 0.33,
    wheelWidth: 0.22,
    wheelBaseHalf: 1.32,
    trackHalf: 0.82,
    suspensionRest: 0.28,
    suspensionStiffness: 42,
    suspensionDamping: 5.8,
    maxSteerRad: 0.56,
    engineForce: 12000,
    brakeForce: 165,
    maxSpeedKmh: 165,
    frictionSlipFront: 2.9,
    frictionSlipRear: 2.7,
    driftSlipRear: 0.72,
    primaryColor: '#2c64a8',
    secondaryColor: '#1b222c',
    isPolice: false,
  },
  sports: {
    id: 'sports',
    label: 'Elbe GT Coupé',
    subtitle: 'High-Speed & Drift für die B71',
    mass: 1340,
    length: 4.48,
    width: 1.96,
    height: 1.24,
    wheelRadius: 0.35,
    wheelWidth: 0.26,
    wheelBaseHalf: 1.46,
    trackHalf: 0.9,
    suspensionRest: 0.24,
    suspensionStiffness: 56,
    suspensionDamping: 7.2,
    maxSteerRad: 0.52,
    engineForce: 21500,
    brakeForce: 220,
    maxSpeedKmh: 245,
    frictionSlipFront: 3.1,
    frictionSlipRear: 2.7,
    driftSlipRear: 0.62,
    primaryColor: '#c9232c',
    secondaryColor: '#1a1d22',
    isPolice: false,
  },
  suv: {
    id: 'suv',
    label: 'Magdeburg Atlas SUV',
    subtitle: 'Hohe Bodenfreiheit & weiches Fahrwerk',
    mass: 1920,
    length: 4.72,
    width: 2.02,
    height: 1.72,
    wheelRadius: 0.41,
    wheelWidth: 0.27,
    wheelBaseHalf: 1.52,
    trackHalf: 0.92,
    suspensionRest: 0.36,
    suspensionStiffness: 48,
    suspensionDamping: 6.4,
    maxSteerRad: 0.48,
    engineForce: 17500,
    brakeForce: 200,
    maxSpeedKmh: 185,
    frictionSlipFront: 2.9,
    frictionSlipRear: 2.8,
    driftSlipRear: 0.85,
    primaryColor: '#8d8576',
    secondaryColor: '#26292e',
    isPolice: false,
  },
  van: {
    id: 'van',
    label: 'Elbe Transporter',
    subtitle: 'Schweres Lieferfahrzeug',
    mass: 2450,
    length: 5.25,
    width: 2.06,
    height: 2.18,
    wheelRadius: 0.39,
    wheelWidth: 0.25,
    wheelBaseHalf: 1.72,
    trackHalf: 0.94,
    suspensionRest: 0.34,
    suspensionStiffness: 58,
    suspensionDamping: 7.6,
    maxSteerRad: 0.46,
    engineForce: 15500,
    brakeForce: 220,
    maxSpeedKmh: 142,
    frictionSlipFront: 2.8,
    frictionSlipRear: 2.8,
    driftSlipRear: 0.92,
    primaryColor: '#e9ecef',
    secondaryColor: '#2e343b',
    isPolice: false,
  },
  police: {
    id: 'police',
    label: 'Polizei Sachsen-Anhalt',
    subtitle: 'Streifenwagen Blau-Silber + LED-Blaulicht',
    mass: 1580,
    length: 4.66,
    width: 1.92,
    height: 1.48,
    wheelRadius: 0.35,
    wheelWidth: 0.24,
    wheelBaseHalf: 1.48,
    trackHalf: 0.88,
    suspensionRest: 0.28,
    suspensionStiffness: 52,
    suspensionDamping: 6.8,
    maxSteerRad: 0.54,
    engineForce: 18500,
    brakeForce: 210,
    maxSpeedKmh: 225,
    frictionSlipFront: 3.1,
    frictionSlipRear: 2.85,
    driftSlipRear: 0.68,
    primaryColor: '#dce2e8',
    secondaryColor: '#1250a3',
    isPolice: true,
  },
};

export const VEHICLE_CLASS_ORDER: VehicleClassId[] = [
  'police',
  'sports',
  'compact',
  'suv',
  'van',
];
