# Minecraft 1.8.9 Erweiterte Mechaniken-Spezifikation (Bed-Break, TNT-Jump, Ladder-Clutch & Water-MLG)

- **Quellcode-Basis:** `D:\mc code\mc-1.8.9-src`
- **Mapping:** Legacy-Fabric-Yarn (`1.8.9+build.604-v2`)
- **Zugehörige Konstanten-Datei:** [mc189_extended_constants.json](file:///d:/full/Downloads/Mc%20training/docs/mc189-physics/mc189_extended_constants.json)
- **Basis-Physik-Spezifikation:** [MC189_PHYSICS_SPEC.md](file:///d:/full/Downloads/Mc%20training/docs/mc189-physics/MC189_PHYSICS_SPEC.md)
- **Verifikationsstatus:** Alle Werte, Java-Datentypen, Bedingungen, Tick-Reihenfolgen und Zeilennummern wurden direkt gegen den lokalen 1.8.9-Quellcode verifiziert. Abweichungen gegenüber gängigen Annahmen/MCP-Hypothesen sind explizit markiert.

## MCP ↔ Yarn Klassen- & Methoden-Zuordnung

| MCP-Name (1.8.9) | Yarn-Name (`1.8.9+build.604-v2`) | Relativer Dateipfad |
| --- | --- | --- |
| `PlayerControllerMP` | `ClientPlayerInteractionManager` | `net/minecraft/client/network/ClientPlayerInteractionManager.java` |
| `ItemInWorldManager` | `ServerPlayerInteractionManager` | `net/minecraft/server/network/ServerPlayerInteractionManager.java` |
| `Block.getPlayerRelativeBlockHardness` | `Block.calcBlockBreakingData` | `net/minecraft/block/Block.java` |
| `EntityPlayer.getToolDigEfficiency` | `PlayerEntity.getMiningSpeed` | `net/minecraft/entity/player/PlayerEntity.java` |
| `EntityPlayer.canHarvestBlock` | `PlayerEntity.isUsingEffectiveTool` | `net/minecraft/entity/player/PlayerEntity.java` |
| `Material.isToolNotRequired` | `Material.doesBlockMovement` *(kontraintuitiver Yarn-Name!)* | `net/minecraft/block/material/Material.java` |
| `BlockBed` / `ItemBed` | `BedBlock` / `BedItem` | `net/minecraft/block/BedBlock.java`, `net/minecraft/item/BedItem.java` |
| `ItemTool` / `ItemPickaxe` / `ItemAxe` / `ItemShears` | `ToolItem` / `PickaxeItem` / `AxeItem` / `ShearsItem` | `net/minecraft/item/*.java` |
| `EntityTNTPrimed` / `BlockTNT` | `TntEntity` / `TntBlock` | `net/minecraft/entity/TntEntity.java`, `net/minecraft/block/TntBlock.java` |
| `Explosion` | `Explosion` | `net/minecraft/world/explosion/Explosion.java` |
| `World.getBlockDensity` | `World.method_3612` | `net/minecraft/world/World.java` |
| `World.handleMaterialAcceleration` | `World.method_3610` | `net/minecraft/world/World.java` |
| `BlockLadder` | `LadderBlock` | `net/minecraft/block/LadderBlock.java` |
| `ItemBucket` / `Item.getMovingObjectPositionFromPlayer` | `BucketItem` / `Item.onHit` | `net/minecraft/item/BucketItem.java`, `net/minecraft/item/Item.java` |
| `BlockLiquid` / `BlockStaticLiquid` | `AbstractFluidBlock` / `FluidBlock` | `net/minecraft/block/AbstractFluidBlock.java`, `net/minecraft/block/FluidBlock.java` |
| `AxisAlignedBB.contract` | `Box.increment` *(verkleinert Box!)* | `net/minecraft/util/math/Box.java` |
| `NetHandlerPlayServer.processPlayer` | `ServerPlayNetworkHandler.onPlayerMove` | `net/minecraft/server/network/ServerPlayNetworkHandler.java` |
| `EntityPlayerMP.handleFalling` | `ServerPlayerEntity.handleFall` | `net/minecraft/entity/player/ServerPlayerEntity.java` |

---

## 1. Block-Abbau, Bed-Break & Block-In

### 1.1 Exakte Abbau-Formel pro Tick
- **Fundstellen:**
  - `net/minecraft/block/Block.java :: Block.calcBlockBreakingData : L813-L820`
  - `net/minecraft/entity/player/PlayerEntity.java :: PlayerEntity.getMiningSpeed : L638-L680`
  - `net/minecraft/entity/player/PlayerInventory.java :: PlayerInventory.getMiningSpeed : L377-L384, canToolBreak : L462-L469`
  - `net/minecraft/block/material/Material.java :: Material.requiresTool : L78-L81, doesBlockMovement : L105-L107`

```java
// Block.java : L813-L820
public float calcBlockBreakingData(PlayerEntity player, World world, BlockPos pos) {
    float f = this.getStrength(world, pos);
    if (f < 0.0F) {
        return 0.0F;
    } else {
        return !player.isUsingEffectiveTool(this)
            ? player.getMiningSpeed(this) / f / 100.0F
            : player.getMiningSpeed(this) / f / 30.0F;
    }
}

// PlayerEntity.java : L638-L680
public float getMiningSpeed(Block block) {
    float f = this.inventory.getMiningSpeed(block);
    if (f > 1.0F) {
        int i = EnchantmentHelper.getEfficiency(this);
        ItemStack itemStack = this.inventory.getMainHandStack();
        if (i > 0 && itemStack != null) {
            f += i * i + 1;
        }
    }
    if (this.hasStatusEffect(StatusEffect.HASTE)) {
        f *= 1.0F + (this.getEffectInstance(StatusEffect.HASTE).getAmplifier() + 1) * 0.2F;
    }
    if (this.hasStatusEffect(StatusEffect.MINING_FATIGUE)) {
        // amplifier 0: 0.3F, 1: 0.09F, 2: 0.0027F, 3+: 8.1E-4F
        f *= g;
    }
    if (this.isSubmergedIn(Material.WATER) && !EnchantmentHelper.hasAquaAffinity(this)) {
        f /= 5.0F;
    }
    if (!this.onGround) {
        f /= 5.0F;
    }
    return f;
}
```

- **Wichtige Code-Befunde & Hypothesen-Präzisierungen:**
  1. **Werkzeugpflicht (`Material.doesBlockMovement()`):** Der Yarn-Methodenname entspricht MCP `isToolNotRequired()`. `requiresTool()` setzt `this.blocksMovement = false` (`Material.java:78-81`). Dadurch gelten für Wolle (`Material.WOOL`), Holz (`Material.WOOD`), Glas (`Material.GLASS`) und Bett (`Material.WOOL`) **kein Werkzeugzwang** → Teiler `30.0F` auch mit bloßer Hand. `Material.STONE` (Endstone, Obsidian, Ton) erfordert hingegen ein passendes Werkzeug (`PickaxeItem.isEffectiveOn`), sonst gilt Teiler `100.0F`.
  2. **Efficiency-Bedingung (`L640`):** Der Bonus `level * level + 1` wird **nur** addiert, wenn die Basis-Werkzeuggeschwindigkeit strikt `> 1.0F` ist. Efficiency auf einem ungeeigneten Werkzeug (z. B. Eff-Spitzhacke auf Wolle oder Eff-Axt auf Bett) hat **keinen Effekt**.
  3. **Haste I / II (`L649`):** `amplifier = 0` (Haste I) → `× 1.2F`, `amplifier = 1` (Haste II) → `× 1.4F` (verifiziert: `+20 %` pro Level).
  4. **Wasser-Malus (`L671-L673`):** Es wird **`isSubmergedIn(Material.WATER)`** (Augen unter Wasser, ohne `AQUA_AFFINITY`) geprüft — **nicht** bloß `isTouchingWater()`. Füße im Wasser ohne untergetauchte Augen geben **keinen** `/ 5.0F`-Malus.
  5. **Luft-Malus (`L675-L677`):** `!this.onGround` → `f /= 5.0F` (verifiziert). Wasser- und Luft-Malus sind multiplikativ (`/ 25.0F` kombiniert).
  6. **Obsidian & Spitzhacken-Tier (`PickaxeItem.java:44-45`):** `PickaxeItem.isEffectiveOn(Blocks.OBSIDIAN)` prüft `this.material.getMiningLevel() == 3` (nur Diamant!). Holz-/Stein-/Eisen-/Gold-Spitzhacken erhalten zwar ihre `miningSpeed` (weil `Material.STONE`), teilen aber durch **`100.0F`** statt `30.0F`.

### 1.2 Block-Härten & Werkzeug-Geschwindigkeiten (code-verifiziert)

| Block | ID | Material | Härte (`float`) | Werkzeug erforderlich? | Fundstelle (`Block.java`) |
| --- | --- | --- | --- | --- | --- |
| Wolle (`wool`) | `35` | `Material.WOOL` | `0.8F` | Nein (`30.0F`) | `L1640` |
| Holzplanken (`planks`) | `5` | `Material.WOOD` | `2.0F` | Nein (`30.0F`) | `L1584` |
| Endstein (`end_stone`) | `121` | `Material.STONE` | `3.0F` | Ja (Spitzhacke) | `L1798` |
| Obsidian (`obsidian`) | `49` | `Material.STONE` | `50.0F` | Ja (Dia-Spitzhacke `lvl 3`) | `L1667` |
| Glas (`glass` / `stained_glass`) | `20` / `95` | `Material.GLASS` | `0.3F` | Nein (`30.0F`) | `L1615, L1749` |
| Bett (`bed`) | `26` | `Material.WOOL` | `0.2F` | Nein (`30.0F`) | `L1631` |
| Ton (`stained_hardened_clay` / `hardened_clay`) | `159` / `172` | `Material.STONE` | `1.25F` | Ja (Spitzhacke) | `L1868, L1886` |
| Leiter (`ladder`) | `65` | `Material.DECORATION` | `0.4F` | Nein (`30.0F`) | `L1691` |
| TNT (`tnt`) | `46` | `Material.TNT` | `0.0F` | Nein (Instant-Break) | `L1661` |
| Unzerstörbar (z. B. Bedrock) | `7` | `Material.STONE` | `-1.0F` | Unzerstörbar (`0.0F`) | `L538, L1591` |

| Werkzeug | Basis-Geschwindigkeit (`float`) | `miningLevel` (`int`) | Besonderheit (Quellcode) |
| --- | --- | --- | --- |
| Leere Hand | `1.0F` | – | `PlayerInventory.java:378` |
| Holz (`WOOD`) | `2.0F` | `0` | `Item.java:1027` |
| Stein (`STONE`) | `4.0F` | `1` | `Item.java:1028` |
| Eisen (`IRON`) | `6.0F` | `2` | `Item.java:1029` |
| Diamant (`DIAMOND`) | `8.0F` | `3` | `Item.java:1030`, `PickaxeItem.java:45` |
| Gold (`GOLD`) | `12.0F` | `0` | `Item.java:1031` |
| Schere (`ShearsItem`) | `5.0F` (Wolle) / `15.0F` (Cobweb, Foliage) / `1.0F` (sonst) | – | `ShearsItem.java:41-43`: strikt `block == Blocks.WOOL`, **nicht** `Blocks.BED`! |
| Schwert (`SwordItem`) | `15.0F` (Cobweb) / `1.5F` (Pflanzen) / `1.0F` (sonst) | – | `SwordItem.java:36-45` |

- **Bett-Abbau-Befund (`BedBlock.java:27`, `ShearsItem.java:43`, `AxeItem.java:20`):** Da `BedBlock` `Material.WOOL` verwendet, aber `ShearsItem` explizit `block == Blocks.WOOL` prüft und `AxeItem` nur `Material.WOOD`/`PLANT`/`REPLACEABLE_PLANT` beschleunigt, haben Hand, Axt und Schere auf dem Bett selbst alle Geschwindigkeit **`1.0F`** (`1.0 / 0.2 / 30.0 = 0.16666667F` pro Tick → **6 Ticks** am Boden ohne Haste).

### 1.3 `blockHitDelay`, Start-Tick-Ablauf & Damage-Step-Stufen
- **Fundstellen:**
  - `net/minecraft/client/MinecraftClient.java :: MinecraftClient.tick : L1596-L1613`
  - `net/minecraft/client/network/ClientPlayerInteractionManager.java :: attackBlock : L151-L181`, `updateBlockBreakingProgress : L194-L240`
  - `net/minecraft/server/network/ServerPlayerInteractionManager.java :: method_10764 : L141, L154`
- **Ablauf im ersten Tick:** `doAttack() → attackBlock()` startet bei `currentBreakingProgress = 0.0F` (sofortiger Abbau bei `calcBlockBreakingData >= 1.0F`, im Survival **ohne** `blockBreakingCooldown = 5`!). Unmittelbar danach im selben Tick läuft `handleBlockBreaking(true) → updateBlockBreakingProgress()`, das den ersten Tick-Fortschritt addiert (`L1613`).
- **`blockBreakingCooldown` (MCP `blockHitDelay`):** Wird im Creative bei jedem `attackBlock()`/`updateBlockBreakingProgress()` (`L155, L204`) und im Survival nach Fertigstellung eines mehrtickigen Abbaus (`L235`) auf **`5` Ticks** gesetzt. Während `blockBreakingCooldown > 0` wird es dekrementiert und kein neuer Block gestartet (`L196-L198`).
- **Damage-Step-Stufen (`crack stage`):**
  - **Client** (`ClientPlayerInteractionManager.java:177, 238`): `(int)(currentBreakingProgress * 10.0F) - 1` → `-1` (kein Overlay) für `< 0.1F`, `0..8` für `0.1F..0.999F`.
  - **Server** (`ServerPlayerInteractionManager.java:141`): `(int)(f * 10.0F)` → `0..9`.
- **Sound-Intervall:** `blockBreakingSoundCooldown % 4.0F == 0.0F` (`L215`).
- **Server-Abbau-Toleranz:** `ServerPlayerInteractionManager.method_10764` (`L154`) akzeptiert `STOP_DESTROY_BLOCK` bereits ab `calcBlockBreakingData * (elapsedTicks + 1) >= 0.7F`.

### 1.4 Bett-Geometrie & Block-In-Prüfung
- **Bett-AABB (`BedBlock.java:133`):** `setBoundingBox(0.0F, 0.0F, 0.0F, 1.0F, 0.5625F, 1.0F)` (`9/16` Block Höhe pro Hälfte).
- **2-Block-Footprint (`BedItem.java:35-49`, `BedBlock.java:113-124`):** Besteht aus `FOOT` und `HEAD` entlang `FACING`. Wird eine Hälfte entfernt, zerstört `BedBlock.neighborUpdate()` die andere Hälfte automatisch mit (`world.setAir(pos)`).
- **Block-In:** Blockplatzierung beim Einbauen folgt exakt `World.canBlockBePlaced` (`MC189_PHYSICS_SPEC.md` §5.3): `hasEntityIn(blockBox, null)` sperrt Platzierung, sobald eine volle Block-AABB die eigene oder gegnerische Spieler-AABB strikt schneidet.

---

## 2. TNT-Jump (`TntEntity`, `TntBlock`, `Explosion`)

### 2.1 `TntEntity`-Physik & Fuse-Timer
- **Fundstellen:**
  - `net/minecraft/entity/TntEntity.java :: TntEntity.<init> : L11-L29`, `tick : L45-L69`, `explode : L71-L74`, `getEyeHeight : L92`
  - `net/minecraft/block/TntBlock.java :: TntBlock.onDestroyedByExplosion : L46-L52`, `activateTnt : L60-L67`

```java
// TntEntity.java : L14, L20-L24, L49-L64, L71-L74
this.setBounds(0.98F, 0.98F);
float g = (float)(Math.random() * (float) Math.PI * 2.0);
this.velocityX = -((float)Math.sin(g)) * 0.02F;
this.velocityY = 0.2F;
this.velocityZ = -((float)Math.cos(g)) * 0.02F;
this.fuseTimer = 80;

// tick():
this.velocityY -= 0.04F;
this.move(this.velocityX, this.velocityY, this.velocityZ);
this.velocityX *= 0.98F;
this.velocityY *= 0.98F;
this.velocityZ *= 0.98F;
if (this.onGround) {
    this.velocityX *= 0.7F;
    this.velocityZ *= 0.7F;
    this.velocityY *= -0.5;
}
if (this.fuseTimer-- <= 0) {
    this.remove();
    if (!this.world.isClient) {
        this.explode();
    }
}

// explode():
float f = 4.0F;
this.world.createExplosion(this, this.x, this.y + this.height / 16.0F, this.z, f, true);
```

- **Exakte Parameter & Abweichungs-Hinweis:**
  - **Fuse-Timer:** Startwert `80` (`int`). Wegen Post-Dekrement **`if (this.fuseTimer-- <= 0)`** (`L60`) explodiert ein gezündetes TNT im **81. `tick()`-Aufruf** (4,05 s nach Spawn).
  - **Ketten-TNT (`TntBlock.java:49`):** `random.nextInt(80 / 4) + 80 / 8` = `10..29` Ticks.
  - **Spawn-Hop:** Zufallswinkel `g` (`Math.random()`), horizontal `0.02F`, vertikal `0.2F` (`float`), Zentrierung `pos + 0.5F` (`TntBlock.java:48, 62`).
  - **Hitbox & `eyeHeight`:** `0.98F × 0.98F`, `eyeHeight = 0.0F`.
  - **Tick-Reihenfolge:** `vy -= 0.04F` → `move()` → `v *= 0.98F` → bei `onGround`: `vx/vz *= 0.7F` (effektiv `0.686F`), `vy *= -0.5` (`double`; nach `Entity.move`-Nullung effektiv `0.0`).
  - **Explosionsursprung:** `y + 0.98F / 16.0F = y + 0.06125F`, Stärke `4.0F`.

### 2.2 Vanilla-Explosionsphysik (`explosionSize = 4.0F`)
- **Fundstellen:**
  - `net/minecraft/world/explosion/Explosion.java :: Explosion.collectBlocksAndDamageEntities : L108-L145`
  - `net/minecraft/world/World.java :: World.method_3612 : L1580-L1607`
  - `net/minecraft/enchantment/ProtectionEnchantment.java :: method_4658 : L82-L89`
  - `net/minecraft/network/packet/s2c/play/ExplosionS2CPacket.java :: <init> : L29-L39`
  - `net/minecraft/client/network/ClientPlayNetworkHandler.java :: onExplosion : L812-L820`
- **Reichweite:** `float r = this.power * 2.0F` = **`8.0F` Blöcke** bei TNT (`Explosion.java:108`).
- **Distanz vs. Richtungsvektor:**
  - Normierte Distanz $x = \text{entity.distanceTo}(e_x, e_y, e_z) / r$ zu den **Füßen** (`entity.y`). Ignoriert falls $x > 1.0$.
  - Richtung $(\hat{d}_x, \hat{d}_y, \hat{d}_z)$ vom Zentrum zur **Augenposition** (`entity.y + entity.getEyeHeight()`).
- **Block-Density / Exposure (`World.method_3612`, `L1580-L1607`):**
  - Abtastgitter über die Entity-AABB mit Schrittweiten `d = 1 / ((w)*2 + 1)`, `e = 1 / ((h)*2 + 1)`, `f = 1 / ((d_z)*2 + 1)` (für Spieler `0.6 × 1.8 × 0.6`: X/Z zentrierter Offset `offsetX/Z`). Strahlen laufen von jedem Abtastpunkt zum Explosionszentrum; `exposure = (float)clearRays / totalRays`.
- **Abstandsgewichtung, Schaden & Knockback:**
  - $a_d = (1.0 - x) \cdot \text{exposure}$
  - Schaden (`int`): $\lfloor ((a_d^2 + a_d) / 2.0) \cdot 8.0 \cdot r + 1.0 \rfloor$ (bei `r = 8.0F`, `ad = 1.0`: max. `65` vor Difficulty-Skalierung; `DamageSource.explosion` ist `scaleWithDifficulty = true`).
  - Knockback serverseitig: `ae = ad - MathHelper.floor(ad * (blastProtLevel * 0.15F))` (wegen `MathHelper.floor` bei `ad <= 1.0` und `level <= 4` in 1.8.9 effektiv unverändert `ae == ad`!), dann `entity.velocity += dir * ae`.
  - Clientseitig via `ExplosionS2CPacket`: `(float)(dir * ad)` wird auf `player.velocityX/Y/Z` **addiert** (`ClientPlayNetworkHandler.java:817-819`).
- **Abgrenzung zu BedWars-Servern:** `NICHT_IM_CODE_GEFUNDEN` — eigene BedWars-TNT-Jump-Multiplikatoren oder reduzierter Eigenschaden sind reine Server-Plugin-Overrides (wie in `MC189_PROJECTILES_SPEC.md` §4).

---

## 3. Ladder-Clutch & Water-Bucket-MLG

### 3.1 Ladder-Clutch (`LadderBlock`, `LivingEntity.isClimbing`, `travel`)
- **Fundstellen:**
  - `net/minecraft/block/LadderBlock.java :: LadderBlock.setBoundingBox : L39-L59`, `canBePlacedAtPos : L71-L81`
  - `net/minecraft/entity/LivingEntity.java :: LivingEntity.isClimbing : L790-L797`, `travel : L1146-L1170`

```java
// LivingEntity.java : L1146-L1165
if (this.isClimbing()) {
    float i = 0.15F;
    this.velocityX = MathHelper.clamp(this.velocityX, (double)(-i), (double)i);
    this.velocityZ = MathHelper.clamp(this.velocityZ, (double)(-i), (double)i);
    this.fallDistance = 0.0F;
    if (this.velocityY < -0.15) {
        this.velocityY = -0.15;
    }
    boolean bl = this.isSneaking() && this instanceof PlayerEntity;
    if (bl && this.velocityY < 0.0) {
        this.velocityY = 0.0;
    }
}
this.move(this.velocityX, this.velocityY, this.velocityZ);
if (this.horizontalCollision && this.isClimbing()) {
    this.velocityY = 0.2;
}
```

- **Exakte Parameter & Regeln:**
  - **Hitbox-Dicke (`LadderBlock.java:43`):** **`0.125F`** (`2/16` Block, in 1.8.9 noch nicht `3/16`!). Solide Kollisionsbox an der jeweiligen Wandfläche (`NORTH`: `z ∈ [0.875, 1.0]`, `SOUTH`: `z ∈ [0.0, 0.125]`, `WEST`: `x ∈ [0.875, 1.0]`, `EAST`: `x ∈ [0.0, 0.125]`).
  - **Platzierbarkeit (`L71-L81`):** Erfordert `isFullCube()` am tragenden Nachbarblock.
  - **`isClimbing()` (`LivingEntity.java:790-797`):** Prüft ausschließlich den Block an `(floor(x), floor(minY), floor(z))` auf `Blocks.LADDER` oder `Blocks.VINE` (außer im Spectator).
  - **Horizontales Clamping:** `±0.15F` (`float` verbreitert zu `double`).
  - **Fall-Reset:** `this.fallDistance = 0.0F` **vor** `move()`.
  - **Max. Fallgeschwindigkeit:** `-0.15` (`double`).
  - **Sneak-Halten:** `if (isSneaking && this instanceof PlayerEntity && velocityY < 0.0) velocityY = 0.0;`.
  - **Hochklettern:** `velocityY = 0.2` (`double`) **ausschließlich** bei `this.horizontalCollision && this.isClimbing()` (kein separates Space-Klettern in 1.8.9!).

### 3.2 Water-Bucket-MLG (`BucketItem`, `AbstractFluidBlock`, `Entity.updateWaterState`)
- **Fundstellen:**
  - `net/minecraft/item/Item.java :: Item.onHit : L453-L470`
  - `net/minecraft/item/BucketItem.java :: BucketItem.onStartUse : L26-L74`, `empty : L90-L120`
  - `net/minecraft/block/AbstractFluidBlock.java :: getHeightPercent : L44-L49`
  - `net/minecraft/entity/Entity.java :: Entity.baseTick : L305`, `updateWaterState : L762-L775`, `fall : L695-L708`
  - `net/minecraft/world/World.java :: World.method_3610 : L1472-L1512`
  - `net/minecraft/entity/LivingEntity.java :: method_2634 : L1109`, `travel : L1194-L1219`, `tickMovement : L1426-L1430`
  - `net/minecraft/server/network/ServerPlayNetworkHandler.java :: onPlayerMove : L291, L355`
- **Raycast & Platzierung (`BucketItem.onStartUse` + `Item.onHit`):**
  - **Reichweite (`Item.java:467`):** **`5.0` (`double`)** — auch im Survival-Modus (größer als Block-Placement `4.5F`!).
  - **Raycast-Flags (`BucketItem.java:28`):** `world.rayTrace(start, end, bl, !bl, false)` — mit vollem Wassereimer (`bl == false`) werden Flüssigkeiten ignoriert und Blöcke ohne Kollisionsbox übersprungen (`ignoreBlockWithoutBoundingBox = true`).
  - **Keine Entity-AABB-Sperre:** `BucketItem.empty()` (`L90-L120`) prüft **nicht** `hasEntityIn` — Wasser kann direkt in die eigene Spieler-Hitbox platziert werden.
- **Wasser-Kollision (`Entity.updateWaterState`, `L762-L775`):**
  - Prüfbox: `getBoundingBox().expand(0.0, -0.4F, 0.0).increment(0.001, 0.001, 0.001)`. Da `Box.increment` (`Box.java:178-186`) die Box um `0.001` **schrumpft**, deckt sie vertikal **`[y + 0.401, y + 1.399]`** ab.
  - Oberflächenhöhe (`AbstractFluidBlock.java:48`, `World.java:1493`): Für Quellwasser (`level = 0`) ist `heightPercent = (0 + 1) / 9.0F`, also Oberfläche bei `blockY + 1 - 1/9 = blockY + 0.8889`.
  - **Fall-Damage-Reset:** Sobald `World.method_3610()` `true` liefert, setzt `updateWaterState()` sofort **`this.fallDistance = 0.0F`**, `this.touchingWater = true` und `this.fireTicks = 0` (`L768-L770`).
  - **Strömung:** `World.method_3610()` (`L1501-L1508`) addiert `vec3d.normalize() * 0.014` (`double`).
- **Bewegungsphysik im Wasser (`LivingEntity.travel`, `L1194-L1219`):**
  - `jumping == true` (`L1427-L1428` → `L1109`): `this.velocityY += 0.04F` (vor `travel()`).
  - Beschleunigung: `0.02F` (mit Depth Strider skaliert gegen `movementSpeed`).
  - Drag: `horizontalDrag = 0.8F`, `verticalDrag = 0.8F` (vor Gravitation).
  - Gravitation: `this.velocityY -= 0.02` (`double`, **nach** `* 0.8F`).
  - Ufer-Hop (`L1215-L1217`): Bei `horizontalCollision` und freiem Raum bei `velocityY + 0.6F - y + oldY` → `this.velocityY = 0.3F`.
- **Exakte MLG-Tick-Bedingung für 1-Block-Quellwasser:**
  - Clientseitig läuft `doUse()` (`MinecraftClient.java:1600-1611`) **vor** `world.tickEntities()` (`L1641`). Damit wird das Wasser vor `baseTick() → updateWaterState()` (`Entity.java:305`) gesetzt.
  - Sobald der Spieler in einen 1-Block-Quellblock bei `blockY = floorY` eintritt (`floorY <= y < floorY + 1.599`), erkennt `updateWaterState()` das Wasser und setzt `fallDistance = 0.0F`, **bevor** `Entity.move() → fall()` auf dem Boden aufsetzt.
  - **Vanilla-Grenzfall (`1-Tick-Durchschlag`):** Befindet sich der Spieler am Ende von Tick `T` noch bei `y >= floorY + 1.599` (noch kein Wasserkontakt) und fällt in Tick `T+1` so schnell (`|vy| > 0.599`), dass `Entity.move()` ihn im selben Tick durch die Wasserbox bis zum Boden bringt, läuft `fall(vy, onGround=true)` **vor** dem nächsten `baseTick() → updateWaterState()` → serverseitig kann über `ServerPlayNetworkHandler.onPlayerMove` (`L291, L355`) Fallschaden auftreten!
