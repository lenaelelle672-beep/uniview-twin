import { useEffect, useMemo, useState } from 'react'
import { Color, type Mesh } from 'three'
import { MeasureSurface } from '../pick/MeasureSurface'
import type { Device } from '../../types'
import { extrudeUp } from '../extrude'
import { b1SlabOutline, ellipseRing, ringFromAabb } from './b1Plan'
import { SLAB_M } from './cut'
import { Ceiling } from './Ceiling'
import {
  columnGeometry,
  coreFloorGeometry,
  diningChairGeometry,
  elevatorGeometry,
  kitchenGeometry,
  privateChairGeometry,
  privateGlassGeometry,
  privateWoodGeometry,
  roundTableGeometry,
  seatGeometry,
  stageGeometry,
  towerCoreGeometry,
} from './geometry'
import {
  B1_ATRIUM,
  B1_CEILING,
  B1_PLAZA,
  b1Columns,
  b1CoreOffset,
  canteenChairs,
  canteenFloorSize,
  canteenPadCenter,
  canteenTables,
  fanOutline,
  fanSeatSlots,
  type Slot,
} from './layout'
import {
  atriumInnerMaterial,
  atriumMaterial,
  canteenMaterial,
  chairMaterial,
  columnMaterial,
  coreMaterial,
  coreWallMaterial,
  darkMaterial,
  fanFloorMaterial,
  kitchenMaterial,
  meetingGlassMaterial,
  seatMaterial,
  slabMaterial,
  stageMaterial,
  woodMaterial,
} from './materials'
import { DeskFlash } from './DeskFlash'
import { FloorMultiOutlines, FocusedDeskOutlines } from './DeskOutline.tsx'
import { FloorDecor } from './lazyFloorDecor'
import { CameraFov } from '../../cameras-demo/lazyCameraFov'
import { ZoneHeat } from './lazyZoneHeat'
import { workspaceFinish } from '../../floors/workspaceFinish'
import { basementRoomLabels } from './roomLabels'
import { InstancedSlots, Workstations } from './Workstations'
import { WorkstationExplodeStems } from './WorkstationExplodeStems'
import { takeWorkstationClick } from './workstationPick'

const tables = canteenTables().map((table) => ({ ...table, rot: 0 }))
const diningChairs = canteenChairs(canteenTables())
const fanSeats = fanSeatSlots()
const columns = b1Columns().map((column) => ({ ...column, rot: 0 }))

export function B1Interior({ slots, colors, devices }: { slots: Slot[]; colors: Color[]; devices: Device[] }) {
  const [slabMesh, setSlabMesh] = useState<Mesh | null>(null)
  const slab = useMemo(() => {
    const geometry = extrudeUp(b1SlabOutline(), SLAB_M)
    geometry.translate(0, -SLAB_M, 0)
    return geometry
  }, [])
  const fan = useMemo(() => extrudeUp(fanOutline(), 0.08), [])
  const court = useMemo(() => extrudeUp(ringFromAabb(B1_PLAZA), 0.05), [])
  const courtInner = useMemo(
    () => extrudeUp(ellipseRing(B1_ATRIUM.cx, B1_ATRIUM.cz, B1_ATRIUM.rx, B1_ATRIUM.rz, 36), 0.08),
    [],
  )
  const canteen = canteenPadCenter()
  const canteenSize = canteenFloorSize()
  const core = b1CoreOffset()
  useEffect(() => {
    return () => {
      slab.dispose()
      fan.dispose()
      court.dispose()
      courtInner.dispose()
    }
  }, [court, courtInner, fan, slab])

  const ceilingX = (B1_CEILING.x0 + B1_CEILING.x1) / 2
  const ceilingZ = (B1_CEILING.z0 + B1_CEILING.z1) / 2

  return (
    <group
      name="FloorInterior"
      position={[0, -5.5 + SLAB_M, 0]}
      onClick={(event) => {
        takeWorkstationClick('B1', event)
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <group name="FloorPlate">
        <mesh ref={setSlabMesh} name="FloorSlab" geometry={slab} material={workspaceFinish('B1')?.floor ?? slabMaterial} receiveShadow />
        <MeasureSurface name="PickBvh:measure-slab" target={slabMesh} />
      </group>
      <ZoneHeat floorId="B1" />
      <CameraFov floorId="B1" />
      <mesh geometry={court} material={atriumMaterial} receiveShadow />
      <mesh geometry={courtInner} material={atriumInnerMaterial} position={[0, 0.02, 0]} />
      <mesh geometry={fan} material={fanFloorMaterial} receiveShadow />
      <mesh geometry={stageGeometry} material={stageMaterial} castShadow receiveShadow />
      <InstancedSlots name="FanSeats" geometry={seatGeometry} material={seatMaterial} slots={fanSeats} />
      <mesh position={[canteen.x, 0.02, canteen.z]} material={canteenMaterial} receiveShadow>
        <boxGeometry args={[canteenSize.w, 0.04, canteenSize.d]} />
      </mesh>
      <InstancedSlots name="CanteenTables" geometry={roundTableGeometry} material={woodMaterial} slots={tables} />
      <InstancedSlots name="CanteenChairs" geometry={diningChairGeometry} material={chairMaterial} slots={diningChairs} />
      <mesh geometry={kitchenGeometry} material={kitchenMaterial} castShadow receiveShadow />
      <mesh geometry={privateWoodGeometry} material={woodMaterial} castShadow receiveShadow />
      <mesh geometry={privateChairGeometry} material={chairMaterial} />
      <mesh geometry={privateGlassGeometry} material={meetingGlassMaterial} />
      <group position={[core.x, 0, core.z]}>
        <mesh geometry={coreFloorGeometry} material={coreMaterial} receiveShadow />
        <mesh geometry={towerCoreGeometry} material={coreWallMaterial} castShadow receiveShadow />
        <mesh geometry={elevatorGeometry} material={darkMaterial} />
      </group>
      <InstancedSlots name="FloorColumns" geometry={columnGeometry} material={columnMaterial} slots={columns} />
      <Workstations slots={slots} colors={colors} floorId="B1" />
      <WorkstationExplodeStems />
      <FloorMultiOutlines floorId="B1" />
      <FocusedDeskOutlines floorId="B1" />
      <DeskFlash floorId="B1" />
      <FloorDecor floorId="B1" devices={devices} labels={basementRoomLabels()} />
      <Ceiling
        width={B1_CEILING.x1 - B1_CEILING.x0}
        depth={B1_CEILING.z1 - B1_CEILING.z0}
        x={ceilingX}
        y={5.5 - SLAB_M - 0.08}
        z={ceilingZ}
      />
    </group>
  )
}
