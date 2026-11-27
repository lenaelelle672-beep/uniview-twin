import type { Object3D } from 'three'

const names = ['Park', 'CourtyardWall', 'PodiumEave', 'Parcel', 'PodiumArcadeColumns', 'Podium'] as const
type CourtNodeName = (typeof names)[number]

/** Track the hosts of the borrowed meshes. Their materials and clipping planes can change in place. */
export class PodiumCourtNodeIndex {
  private root: Object3D | null = null
  private nodes = new Map<CourtNodeName, Object3D>()
  private watched = new Set<Object3D>()
  private dirty = true
  private readonly invalidate = () => { this.dirty = true }

  sync(root: Object3D): void {
    if (this.root !== root) {
      this.dispose()
      this.root = root
    }
    if (this.dirty) this.refresh()
  }

  get(name: CourtNodeName): Object3D | undefined {
    if (this.dirty) this.refresh()
    return this.nodes.get(name)
  }

  private refresh(): void {
    const root = this.root
    if (!root) return
    const hosts = new Set<Object3D>([root])
    this.nodes.clear()
    for (const name of names) {
      const node = root.getObjectByName(name)
      if (!node) continue
      this.nodes.set(name, node)
      for (let host = node.parent; host && !hosts.has(host); host = host.parent) hosts.add(host)
    }
    // In model view Park is absent. The anonymous Site wrapper stays mounted
    // while React swaps its plinth for the group that contains Park.
    if (!this.nodes.has('Park')) {
      for (const child of root.children) {
        if (child.type === 'Group') hosts.add(child)
      }
    }
    for (const host of this.watched) {
      if (!hosts.has(host)) this.unwatch(host)
    }
    for (const host of hosts) {
      if (this.watched.has(host)) continue
      host.addEventListener('childadded', this.invalidate)
      host.addEventListener('childremoved', this.invalidate)
    }
    this.watched = hosts
    this.dirty = false
  }

  private unwatch(host: Object3D): void {
    host.removeEventListener('childadded', this.invalidate)
    host.removeEventListener('childremoved', this.invalidate)
  }

  dispose(): void {
    for (const host of this.watched) this.unwatch(host)
    this.watched.clear()
    this.nodes.clear()
    this.root = null
    this.dirty = true
  }
}
