# Minecraft 1.8.9 Physik-, Movement-, Bridging- & PvP-Spezifikation (Code-verifiziert)

- **Quellcode-Basis:** `D:\mc code\mc-1.8.9-src`
- **Mapping:** Legacy-Fabric-Yarn (`1.8.9+build.604-v2`)
- **Zugehörige Konstanten-Datei:** `docs/mc189-physics/mc189_constants.json`
- **Verifikationsstatus:** Alle Werte, Datentypen, Bedingungen, Formeln und Code-Ausschnitte wurden direkt aus dem lokalen 1.8.9-Quellcode extrahiert und zeilengenau belegt. Keine Bereiche fehlten (`NICHT_IM_CODE_GEFUNDEN`: keine).

## MCP ↔ Yarn Klassen- & Methoden-Zuordnung

| MCP-Name (1.8.9) | Yarn-Name (`1.8.9+build.604-v2`) | Relativer Dateipfad |
| --- | --- | --- |
| `Timer` | `ClientTickTracker` | `net/minecraft/client/render/ClientTickTracker.java` |
| `Minecraft` | `MinecraftClient` | `net/minecraft/client/MinecraftClient.java` |
| `MathHelper` | `MathHelper` | `net/minecraft/util/math/MathHelper.java` |
| `MouseHelper` | `MouseInput` | `net/minecraft/client/MouseInput.java` |
| `GameSettings` | `GameOptions` | `net/minecraft/client/option/GameOptions.java` |
| `EntityRenderer` | `GameRenderer` | `net/minecraft/client/render/GameRenderer.java` |
| `MovementInput` / `MovementInputFromOptions` | `Input` / `KeyboardInput` | `net/minecraft/client/input/Input.java`, `KeyboardInput.java` |
| `Entity` | `Entity` | `net/minecraft/entity/Entity.java` |
| `EntityLivingBase` | `LivingEntity` | `net/minecraft/entity/LivingEntity.java` |
| `EntityPlayer` | `PlayerEntity` | `net/minecraft/entity/player/PlayerEntity.java` |
| `AbstractClientPlayer` | `AbstractClientPlayerEntity` | `net/minecraft/client/network/AbstractClientPlayerEntity.java` |
| `EntityPlayerSP` | `ClientPlayerEntity` | `net/minecraft/entity/player/ClientPlayerEntity.java` |
| `EntityOtherPlayerMP` | `OtherClientPlayerEntity` | `net/minecraft/entity/player/OtherClientPlayerEntity.java` |
| `EntityPlayerMP` | `ServerPlayerEntity` | `net/minecraft/entity/player/ServerPlayerEntity.java` |
| `PlayerCapabilities` | `PlayerAbilities` | `net/minecraft/entity/player/PlayerAbilities.java` |
| `SharedMonsterAttributes` | `EntityAttributes` | `net/minecraft/entity/attribute/EntityAttributes.java` |
| `ModifiableAttributeInstance` | `EntityAttributeInstanceImpl` | `net/minecraft/entity/attribute/EntityAttributeInstanceImpl.java` |
| `PlayerControllerMP` | `ClientPlayerInteractionManager` | `net/minecraft/client/network/ClientPlayerInteractionManager.java` |
| `NetHandlerPlayServer` | `ServerPlayNetworkHandler` | `net/minecraft/server/network/ServerPlayNetworkHandler.java` |
| `C0BPacketEntityAction` | `ClientCommandC2SPacket` | `net/minecraft/network/packet/c2s/play/ClientCommandC2SPacket.java` |
| `AxisAlignedBB` | `Box` | `net/minecraft/util/math/Box.java` |
| `Vec3` | `Vec3d` | `net/minecraft/util/math/Vec3d.java` |
| `MovingObjectPosition` | `BlockHitResult` | `net/minecraft/util/hit/BlockHitResult.java` |
| `ItemBlock` / `ItemSword` | `BlockItem` / `SwordItem` | `net/minecraft/item/BlockItem.java`, `SwordItem.java` |
| `Block` / `BlockIce` / `BlockPackedIce` / `BlockSlime` | `Block` / `IceBlock` / `PackedIceBlock` / `SlimeBlock` | `net/minecraft/block/*.java` |
| `World` | `World` | `net/minecraft/world/World.java` |

---

## 1. Tick-System, Ausführungsreihenfolge & Math-Engine

### 1.1 Tickrate, Clamping & `tickDelta` (`renderPartialTicks`)
- **Fundstellen:**
  - `net/minecraft/client/MinecraftClient.java :: MinecraftClient.ticker : L207`
  - `net/minecraft/client/render/ClientTickTracker.java :: ClientTickTracker.tick : L10-L61`
  - `net/minecraft/client/MinecraftClient.java :: MinecraftClient.runGameLoop : L811-L862`

```java
// MinecraftClient.java : L207
private ClientTickTracker ticker = new ClientTickTracker(20.0F);

// ClientTickTracker.java : L50-L60
double f = (d - this.field_1041) * this.field_1045;
this.field_1041 = d;
f = MathHelper.clamp(f, 0.0, 1.0);
this.lastFrameDuration = (float)(this.lastFrameDuration + f * this.speed * this.ticksPerSecond);
this.ticksThisFrame = (int)this.lastFrameDuration;
this.lastFrameDuration = this.lastFrameDuration - this.ticksThisFrame;
if (this.ticksThisFrame > 10) {
    this.ticksThisFrame = 10;
}
this.tickDelta = this.lastFrameDuration;
```

- **Exakte Parameter & Formeln:**
  - `ticksPerSecond = 20.0F` (`float`) → **50 ms pro Tick** ($1000.0 / 20.0 = 50.0\text{ ms}$).
  - Zeit-Delta pro Frame `f` (`double`, in Sekunden) wird auf `[0.0, 1.0]` geclampt (`L52`).
  - `speed = 1.0F` (`float`, `L14`).
  - Akkumulator `lastFrameDuration` (`float`): `Math.fround(lastFrameDuration + f * speed * 20.0)`.
  - `ticksThisFrame = Math.trunc(lastFrameDuration)` (`int`), geclampt auf maximal **`10`** Ticks pro Frame (`L56-L58`).
  - `tickDelta` (MCP `renderPartialTicks`, `float`): Nachkomma-Rest `lastFrameDuration - ticksThisFrame` in `[0.0F, 1.0F)`.
  - In `MinecraftClient.runGameLoop()` (`L823, L837-L839, L860`):
    1. `this.ticker.tick()`
    2. `for (int i = 0; i < this.ticker.ticksThisFrame; i++) { this.tick(); }`
    3. `this.gameRenderer.render(this.ticker.tickDelta, l)` → liest **jeden Render-Frame** die Maus-Deltas und ruft `ClientPlayerEntity.increaseTransforms(...)` sowie `GameRenderer.renderWorld(tickDelta, ...) → updateTargetedEntity(tickDelta)` auf (`GameRenderer.java:860-882, 1028`).

### 1.2 Exakte Ausführungsreihenfolge innerhalb eines Client-Ticks
- **Fundstellen:**
  - `net/minecraft/client/MinecraftClient.java :: MinecraftClient.tick : L1309-L1675`
  - `net/minecraft/world/World.java :: World.tickEntities : L1145-L1228`
  - `net/minecraft/entity/player/ClientPlayerEntity.java :: ClientPlayerEntity.tick : L113-L123`
  - `net/minecraft/entity/player/PlayerEntity.java :: PlayerEntity.tick : L188-L233`
  - `net/minecraft/entity/LivingEntity.java :: LivingEntity.tick : L1253-L1290`
  - `net/minecraft/entity/player/ClientPlayerEntity.java :: ClientPlayerEntity.tickMovement : L493-L642`
  - `net/minecraft/entity/player/PlayerEntity.java :: PlayerEntity.tickMovement : L428-L456`
  - `net/minecraft/entity/LivingEntity.java :: LivingEntity.tickMovement : L1379-L1452`

**Exakte Reihenfolge pro 20-TPS-Tick (`MinecraftClient.tick()`):**
1. **`blockPlaceDelay` dekrementieren** (`L1310-L1312`): `if (blockPlaceDelay > 0) blockPlaceDelay--;`
2. **`inGameHud.tick()`** (`L1316`)
3. **`gameRenderer.updateTargetedEntity(1.0F)`** (`L1320`, MCP `getMouseOver(1.0F)`): Raycast auf Basis der aktuellen Kamera-Rotation (die im letzten Frame aktualisiert wurde) und der Entity-Positionen vom Ende des vorherigen Ticks!
4. **`interactionManager.tick()`** (`L1323`): Hotbar-Slot-Sync & Netzwerk-Tick.
5. **Mouse-Event-Queue (`while (Mouse.next())`)** (`L1378-L1414`): Aktualisiert `KeyBinding.setKeyPressed` und inkrementiert `timesPressed` über `KeyBinding.onKeyPressed`.
6. **`attackCooldown` dekrementieren** (`L1416-L1418`): `if (attackCooldown > 0) attackCooldown--;` (MCP `leftClickCounter`).
7. **Keyboard-Event-Queue (`while (Keyboard.next())`)** (`L1422-L1545`): Aktualisiert Tastatur-`KeyBinding`-Zustände.
8. **Hotbar / Inventar / Drop / Chat** (`L1547-L1580`).
9. **Klick- & Item-Use-Verarbeitung** (`L1582-L1613`):
   - Falls `player.isUsingItem()`: Wenn `!useKey.isPressed()` → `stopUsingItem(player)`; danach werden alle gepufferten `attackKey`/`useKey`/`pickItemKey` Klicks verworfen (`while (...wasPressed()) {}`).
   - Sonst (`!player.isUsingItem()`):
     - `while (attackKey.wasPressed()) this.doAttack();` (`L1596-L1598`, MCP `clickMouse`)
     - `while (useKey.wasPressed()) this.doUse();` (`L1600-L1602`, MCP `rightClickMouse`)
     - `while (pickItemKey.wasPressed()) this.doPick();` (`L1604-L1606`)
   - Gehaltener Rechtsklick: `if (useKey.isPressed() && blockPlaceDelay == 0 && !player.isUsingItem()) this.doUse();` (`L1609-L1611`)
   - `this.handleBlockBreaking(currentScreen == null && attackKey.isPressed() && focused);` (`L1613`) → **setzt `attackCooldown = 0`, falls LMB nicht gehalten wird!** (`L1150-L1152`)
10. **`gameRenderer.tick()`** (`L1627`) → `updateMovementFovMultiplier()` (`GameRenderer.java:278`).
11. **`worldRenderer.tick()`** (`L1632`).
12. **`world.tickEntities()`** (`L1641`) → ruft für den Spieler `ClientPlayerEntity.tick()` (`L113`) auf:
    1. `super.tick()` → `PlayerEntity.tick()` (`L188`) → `super.tick()` (`L233`) → `LivingEntity.tick()` (`L1253`):
       - `super.tick()` → `Entity.baseTick()` (`Entity.java:254`): speichert `prevX/Y/Z/Pitch/Yaw`, `LivingEntity.baseTick()` (`L228-L234`) dekrementiert `hurtTime` und `timeUntilRegen`.
       - `LivingEntity.tick()` (`L1290`) ruft polymorph `ClientPlayerEntity.tickMovement()` (`L493`) auf:
         - Dekrementiert `ticksSinceSprintingChanged` (`L494-L499`) und `field_1763` (Sprint-Double-Tap-Timer, `L501-L503`).
         - Speichert alte Input-Flags (`bl`, `bl2`, `bl3 = input.movementForward >= 0.8F`, `L540-L543`).
         - **`this.input.tick()`** (`L544`, MCP `updatePlayerMoveState`) → `KeyboardInput.tick()`.
         - Item-Use-Slowdown (`* 0.2F`, `L545-L549`).
         - `pushOutOfBlocks` (`L551-L554`).
         - Sprint-Start/Stop-Logik (`L555-L582`).
         - `super.tickMovement()` (`L637`) → `PlayerEntity.tickMovement()` (`L428`):
           - `super.tickMovement()` (`L445`) → `LivingEntity.tickMovement()` (`L1379`):
             - `jumpingCooldown--` (`L1380-L1382`).
             - **Velocity-Cutoff** `< 0.005` → `0.0` (`L1400-L1410`).
             - `tickNewAi()` (`L1420`) → `ClientPlayerEntity.tickNewAi()` (`L475`): kopiert `input` in `sidewaysSpeed`/`forwardSpeed`/`jumping`.
             - **Jump-Check** (`L1426-L1437`): ruft `jump()`, setzt `jumpingCooldown = 10` (oder `0` wenn nicht gedrückt).
             - **Input-Dämpfung** (`L1441-L1442`): `sidewaysSpeed *= 0.98F; forwardSpeed *= 0.98F;`.
             - **`travel(sidewaysSpeed, forwardSpeed)`** (`L1444`, MCP `moveEntityWithHeading`) → `Entity.updateVelocity` (`moveFlying`) → **`Entity.move`** (`moveEntity`, inkl. Sneak-Edge-Clipping) → Gravitation (`- 0.08`), Y-Drag (`* 0.98F`), XZ-Reibung (`* k`).
           - **Nach `super.tickMovement()`** (`PlayerEntity.java:451-456`): aktualisiert `this.flyingSpeed` (`0.02F` bzw. `0.026F` bei Sprint) und `setMovementSpeed(...)`. *(1-Tick-Verzögerung auf Luft-Sprint-Beschleunigung!)*
    2. **`this.sendMovementPackets()`** (`ClientPlayerEntity.java:120`, MCP `onUpdateWalkingPlayer`): sendet `ClientCommandC2SPacket` (`START/STOP_SPRINTING`, `START/STOP_SNEAKING`) und `PlayerMoveC2SPacket`.
13. **`world.tick()`** (`L1657`).

### 1.3 `MathHelper`-Engine
- **Fundstelle:** `net/minecraft/util/math/MathHelper.java :: MathHelper : L10-L45, L156-L180, L403-L406`

```java
// MathHelper.java : L10, L16-L22, L42-L45, L156-L167, L403-L406
private static final float[] SINE_TABLE = new float[65536];

public static float sin(float f) {
    return SINE_TABLE[(int)(f * 10430.378F) & 65535];
}
public static float cos(float f) {
    return SINE_TABLE[(int)(f * 10430.378F + 16384.0F) & 65535];
}
public static int floor(double d) {
    int i = (int)d;
    return d < i ? i - 1 : i;
}
public static float wrapDegrees(float degrees) {
    degrees %= 360.0F;
    if (degrees >= 180.0F) { degrees -= 360.0F; }
    if (degrees < -180.0F) { degrees += 360.0F; }
    return degrees;
}
static {
    for (int i = 0; i < 65536; i++) {
        SINE_TABLE[i] = (float)Math.sin(i * Math.PI * 2.0 / 65536.0);
    }
}
```

- **TypeScript-Portierungs-Hinweise:**
  - `SINE_TABLE` als `Float32Array(65536)` initialisieren: `SINE_TABLE[i] = Math.fround(Math.sin(i * Math.PI * 2.0 / 65536.0))`.
  - In `sin(f)` / `cos(f)`: `f` per `Math.fround` als 32-Bit-Float behandeln: `const idx = Math.trunc(Math.fround(Math.fround(f) * 10430.378)) & 65535` (für `cos`: `+ 16384.0` ebenfalls in `Math.fround`). Wichtig: Java `(int)` rundet Richtung 0 (`Math.trunc`), nicht `Math.floor`!
  - In JavaScript `Math.floor(d)` entspricht exakt `MathHelper.floor(double d)` für normale endliche Koordinaten.
  - Die feste Tick-Reihenfolge (`updateTargetedEntity → Input/Clicks → tickMovement → sendMovementPackets`) ist zwingend: Ein Angriff in `doAttack()` passiert **vor** `tickMovement()` und `sendMovementPackets()` im selben Tick – genau daraus entsteht die W-Tap-/Sprint-Reset-Mechanik!

---

## 2. Spieler-Geometrie, Hitbox, Kamera, Sensitivity & FOV

### 2.1 Hitbox-Maße & AABB-Konstruktion
- **Fundstellen:**
  - `net/minecraft/entity/Entity.java :: Entity.<init> : L146-L147`
  - `net/minecraft/entity/Entity.java :: Entity.updatePosition : L230-L237`
  - `net/minecraft/entity/LivingEntity.java :: LivingEntity.<init> : L130`
  - `net/minecraft/entity/player/PlayerEntity.java :: PlayerEntity.afterSpawn : L414`, `awaken : L1152`

```java
// Entity.java : L146-L147, L230-L237
this.width = 0.6F;
this.height = 1.8F;

public void updatePosition(double x, double y, double z) {
    this.x = x;
    this.y = y;
    this.z = z;
    float f = this.width / 2.0F;
    float g = this.height;
    this.setBoundingBox(new Box(x - f, y, z - f, x + f, y + g, z + f));
}

// LivingEntity.java : L130
this.stepHeight = 0.6F;
```

- **Exakte Maße:**
  - `width = 0.6F` (`float`) → Halbe Breite `f = width / 2.0F = 0.3F` (`Math.fround(0.6) / 2 = 0.30000001192092896` in `double`!).
  - `height = 1.8F` (`float`, in `double`: `1.7999999523162842`).
  - `stepHeight = 0.6F` (`float`).
  - AABB aus `(x, y, z)`: `[x - 0.3F, y, z - 0.3F]` bis `[x + 0.3F, y + 1.8F, z + 0.3F]`.

### 2.2 Augenhöhe (`eyeHeight`) & Sneak-Hitbox-Verhalten
- **Fundstelle:** `net/minecraft/entity/player/PlayerEntity.java :: PlayerEntity.getEyeHeight : L1628-L1639`

```java
// PlayerEntity.java : L1628-L1639
@Override
public float getEyeHeight() {
    float f = 1.62F;
    if (this.isSleeping()) {
        f = 0.2F;
    }
    if (this.isSneaking()) {
        f -= 0.08F;
    }
    return f;
}
```

- **Exakte Werte:**
  - Stehend: `1.62F` (`float`)
  - Sneakend: `Math.fround(1.62F - 0.08F)` = `1.54F` (`float`)
  - Schlafend: `0.2F` (`float`)
- **Kollisions-Hitbox beim Sneaken in 1.8.9:** Ändert sich **NICHT**! In `PlayerEntity` und `ClientPlayerEntity` existiert kein `setBounds`-Aufruf beim Sneaken (`setBounds(0.6F, 1.8F)` bleibt konstant; nur beim Schlafen wird `setBounds(0.2F, 0.2F)` verwendet, `PlayerEntity.java:512, 1097`). Die niedrigere Sneak-Hitbox (`1.5F`) wurde erst in späteren Minecraft-Versionen eingeführt.

### 2.3 Kamera-Rotation & Sensitivity-Kurve
- **Fundstellen:**
  - `net/minecraft/client/MouseInput.java :: MouseInput.updateMouse : L24-L27`
  - `net/minecraft/client/option/GameOptions.java :: GameOptions.sensitivity : L69`
  - `net/minecraft/client/render/GameRenderer.java :: GameRenderer.render : L859-L883`
  - `net/minecraft/entity/Entity.java :: Entity.increaseTransforms : L240-L248`

```java
// GameRenderer.java : L860-L882
this.client.mouse.updateMouse();
float f = this.client.options.sensitivity * 0.6F + 0.2F;
float g = f * f * f * 8.0F;
float h = this.client.mouse.x * g;
float i = this.client.mouse.y * g;
int j = 1;
if (this.client.options.invertYMouse) {
    j = -1;
}
...
this.client.player.increaseTransforms(h, i * j);

// Entity.java : L240-L248
public void increaseTransforms(float yaw, float pitch) {
    float f = this.pitch;
    float g = this.yaw;
    this.yaw = (float)(this.yaw + yaw * 0.15);
    this.pitch = (float)(this.pitch - pitch * 0.15);
    this.pitch = MathHelper.clamp(this.pitch, -90.0F, 90.0F);
    this.prevPitch = this.prevPitch + (this.pitch - f);
    this.prevYaw = this.prevYaw + (this.yaw - g);
}
```

- **Exakte Formel:**
  - `sensitivity` (`float`, Standard `0.5F`, GUI-Anzeige `0%`–`200%` entspricht `0.0F`–`1.0F`, `GameOptions.java:69, 551`).
  - $f = \text{fround}(\text{sensitivity} \cdot 0.6\text{f} + 0.2\text{f})$
  - $g = \text{fround}(f \cdot f \cdot f \cdot 8.0\text{f})$
  - $\Delta\text{yaw} = \text{fround}(\text{yaw} + (\text{double})(\Delta x \cdot g) \cdot 0.15)$
  - $\Delta\text{pitch} = \text{clamp}(\text{fround}(\text{pitch} - (\text{double})(\Delta y \cdot g \cdot j) \cdot 0.15),\; -90.0\text{f},\; 90.0\text{f})$
  - Bei Standard-Sensitivity `0.5F`: $f = 0.5$, $g = 1.0$, also **$0.15^\circ$ pro rohem Maus-Count**!
- **TypeScript-Portierungs-Hinweis (WICHTIG!):**
  - LWJGL `Mouse.getDY()` (`MouseInput.java:26`) ist **positiv nach oben**, weshalb `Entity.increaseTransforms` `this.pitch - pitch * 0.15` subtrahiert (Maus nach oben → Pitch kleiner → Blick nach oben).
  - Browser `MouseEvent.movementY` bei Pointer Lock ist **positiv nach unten**! Im Browser muss `mouseY = -event.movementY` übergeben werden (oder `+` statt `-` verwendet werden), sonst ist die Y-Achse invertiert.

### 2.4 FOV-Berechnung & Glättung
- **Fundstellen:**
  - `net/minecraft/client/option/GameOptions.java :: GameOptions.fov : L196, L1079`
  - `net/minecraft/entity/player/PlayerAbilities.java :: PlayerAbilities.walkSpeed : L14`
  - `net/minecraft/client/network/AbstractClientPlayerEntity.java :: AbstractClientPlayerEntity.getSpeed : L87-L112`
  - `net/minecraft/client/render/GameRenderer.java :: GameRenderer.updateMovementFovMultiplier : L425-L441`
  - `net/minecraft/client/render/GameRenderer.java :: GameRenderer.getFov : L443-L466`

```java
// AbstractClientPlayerEntity.java : L87-L112
public float getSpeed() {
    float f = 1.0F;
    if (this.abilities.flying) { f *= 1.1F; }
    EntityAttributeInstance attr = this.initializeAttribute(EntityAttributes.GENERIC_MOVEMENT_SPEED);
    f = (float)(f * ((attr.getValue() / this.abilities.getWalkSpeed() + 1.0) / 2.0));
    if (this.abilities.getWalkSpeed() == 0.0F || Float.isNaN(f) || Float.isInfinite(f)) {
        f = 1.0F;
    }
    if (this.isUsingItem() && this.getUsedItem().getItem() == Items.BOW) {
        int i = this.getRemainingUseTime();
        float g = i / 20.0F;
        if (g > 1.0F) { g = 1.0F; } else { g *= g; }
        f *= 1.0F - g * 0.15F;
    }
    return f;
}

// GameRenderer.java : L432-L440, L448-L464
this.lastMovementFovMultiplier = this.movementFovMultiplier;
this.movementFovMultiplier = this.movementFovMultiplier + (f - this.movementFovMultiplier) * 0.5F;
if (this.movementFovMultiplier > 1.5F) { this.movementFovMultiplier = 1.5F; }
if (this.movementFovMultiplier < 0.1F) { this.movementFovMultiplier = 0.1F; }
...
f = this.client.options.fov;
f *= this.lastMovementFovMultiplier + (this.movementFovMultiplier - this.lastMovementFovMultiplier) * tickDelta;
```

- **Exakte Werte & Formel:**
  - Basis-FOV: Standard `70.0F`, Bereich `[30.0F, 110.0F]` (`GameOptions.java:196, 1079`).
  - `abilities.walkSpeed = 0.1F` (`PlayerAbilities.java:14`).
  - Sprint-Ziel-Multiplikator: Da `GENERIC_MOVEMENT_SPEED` beim Sprinten um `0.3F` (Operation `2`, also `× 1.3`) steigt:
    $$f_{\text{sprint}} = \frac{1.3 + 1.0}{2.0} = 1.15\text{F} \quad (+15\%\text{ FOV})$$
  - Glättung pro Tick (in `GameRenderer.tick()`, `L278`): exponentielles Nachziehen mit Faktor `0.5F`, geclampt auf `[0.1F, 1.5F]`.
  - Render-Interpolation mit `tickDelta`: `fov * lerp(lastMovementFovMultiplier, movementFovMultiplier, tickDelta)`.
  - Unter Wasser (`Material.WATER`): `f = f * 60.0F / 70.0F` (`L460-L462`).

---

## 3. Movement, Beschleunigung, Reibung, Springen & Luftphysik

### 3.1 Input-Werte, Sneak- & Item-Use-Multiplikator
- **Fundstellen:**
  - `net/minecraft/client/input/KeyboardInput.java :: KeyboardInput.tick : L16-L41`
  - `net/minecraft/entity/player/ClientPlayerEntity.java :: ClientPlayerEntity.tickMovement : L544-L549`
  - `net/minecraft/entity/LivingEntity.java :: LivingEntity.tickMovement : L1441-L1443`

```java
// KeyboardInput.java : L17-L40
this.movementSideways = 0.0F;
this.movementForward = 0.0F;
if (this.options.forwardKey.isPressed()) { this.movementForward++; }
if (this.options.backKey.isPressed())    { this.movementForward--; }
if (this.options.leftKey.isPressed())    { this.movementSideways++; }
if (this.options.rightKey.isPressed())   { this.movementSideways--; }
this.jumping = this.options.jumpKey.isPressed();
this.sneaking = this.options.sneakKey.isPressed();
if (this.sneaking) {
    this.movementSideways = (float)(this.movementSideways * 0.3);
    this.movementForward = (float)(this.movementForward * 0.3);
}

// ClientPlayerEntity.java : L544-L549
this.input.tick();
if (this.isUsingItem() && !this.hasVehicle()) {
    this.input.movementSideways *= 0.2F;
    this.input.movementForward *= 0.2F;
    this.field_1763 = 0;
}

// LivingEntity.java : L1441-L1444
this.sidewaysSpeed *= 0.98F;
this.forwardSpeed *= 0.98F;
this.field_6782 *= 0.9F;
this.travel(this.sidewaysSpeed, this.forwardSpeed);
```

- **Wichtige Details:**
  - Basiswerte: `±1.0F` (`forward`: W = `+1.0F`, S = `-1.0F`; `sideways`: A = `+1.0F`, D = `-1.0F`).
  - Sneak-Multiplikator: `(float)(val * 0.3)` (`double` `0.3`, dann Cast auf `float` → `0.3F`), angewendet in `KeyboardInput.tick()`.
  - Item-Use-/Block-Hit-Multiplikator: `*= 0.2F` (`float`), angewendet in `ClientPlayerEntity.tickMovement()` direkt nach `this.input.tick()`. Gleichzeitig wird `field_1763 = 0` gesetzt (Double-Tap-W-Timer zurückgesetzt).
  - Unmittelbar vor `travel()` multipliziert `LivingEntity.tickMovement()` beide Achsen mit **`0.98F`**. (Dadurch hat reines `W` die Länge `0.98F`, während `W+A`/`W+D` die Länge $\sqrt{2} \cdot 0.98 \approx 1.3859 > 1.0$ hat und in `updateVelocity` auf `1.0` normalisiert wird → **45°-Strafe ist in 1.8.9 um $1 / 0.98 \approx 2.04\%$ schneller**!)

### 3.2 Sprint-Zustandsmaschine (Start & Abbruch)
- **Fundstellen:**
  - `net/minecraft/entity/player/ClientPlayerEntity.java :: ClientPlayerEntity.setSprinting : L354-L357`, `tickMovement : L494-L503, L540-L582`
  - `net/minecraft/entity/LivingEntity.java :: LivingEntity.SPRINTING_SPEED_MODIFIER : L56-L58`, `setSprinting : L1024-L1034`
  - `net/minecraft/entity/player/PlayerEntity.java :: PlayerEntity.attack : L968-L973`

```java
// ClientPlayerEntity.java : L354-L357
@Override
public void setSprinting(boolean sprinting) {
    super.setSprinting(sprinting);
    this.ticksSinceSprintingChanged = sprinting ? 600 : 0;
}

// ClientPlayerEntity.java : L540-L582
boolean bl = this.input.jumping;
boolean bl2 = this.input.sneaking;
float f = 0.8F;
boolean bl3 = this.input.movementForward >= f;
this.input.tick();
...
boolean bl4 = this.getHungerManager().getFoodLevel() > 6.0F || this.abilities.allowFlying;
if (this.onGround && !bl2 && !bl3 && this.input.movementForward >= f
    && !this.isSprinting() && bl4 && !this.isUsingItem()
    && !this.hasStatusEffect(StatusEffect.BLINDNESS)) {
    if (this.field_1763 <= 0 && !this.client.options.sprintKey.isPressed()) {
        this.field_1763 = 7;
    } else {
        this.setSprinting(true);
    }
}
if (!this.isSprinting() && this.input.movementForward >= f && bl4
    && !this.isUsingItem() && !this.hasStatusEffect(StatusEffect.BLINDNESS)
    && this.client.options.sprintKey.isPressed()) {
    this.setSprinting(true);
}
if (this.isSprinting() && (this.input.movementForward < f || this.horizontalCollision || !bl4)) {
    this.setSprinting(false);
}
```

- **Start-Bedingungen:**
  - Forward-Schwelle: `input.movementForward >= 0.8F`.
  - Hunger: `foodLevel > 6.0F || abilities.allowFlying` (also mindestens 7 halbe Keulen).
  - Kein Item-Use (`!isUsingItem()`), keine Blindness (`!hasStatusEffect(BLINDNESS)`).
  - **Double-Tap-W (`field_1763`, MCP `sprintToggleTimer`):** Nur bei `onGround && !prevSneaking && !(prevForward >= 0.8F)`. Erstes Drücken setzt `field_1763 = 7` (Ticks); zweites Drücken innerhalb der 7 Ticks aktiviert `setSprinting(true)`.
  - **Sprint-Taste (`sprintKey.isPressed()`):** Aktiviert `setSprinting(true)` sofort, **auch in der Luft** (kein `onGround`-Check in `L571-L578`!).
- **Abbruch-Bedingungen:**
  1. `input.movementForward < 0.8F` (`L580`): umfasst Loslassen von `W`, `S` drücken (auch `W+S` ergibt `0.0F`), reines Seitwärtslaufen (`A`/`D` → `0.0F`), Sneaken (`0.3F < 0.8F`) und Item-Use/Block-Hit (`0.2F < 0.8F`).
  2. `this.horizontalCollision == true` (`L580`, Kollision mit einer Wand).
  3. `!bl4` (`L580`, Hunger $\le 6$ ohne Flugfähigkeit).
  4. `ticksSinceSprintingChanged` läuft nach **`600` Ticks (30 s)** auf `0` ab (`L356, L494-L499`).
  5. **Angriff (`PlayerEntity.attack`, `L968-L973`):** Bei Treffer (`bl3 == true`) mit `i > 0` (Sprint oder Knockback-Verzauberung) wird `this.setSprinting(false)` aufgerufen.

### 3.3 Boden- & Luftphysik in `LivingEntity.travel` (`moveEntityWithHeading`)
- **Fundstellen:**
  - `net/minecraft/entity/player/PlayerEntity.java :: PlayerEntity.initializeAttributes : L136`, `field_4006 : L114`, `tickMovement : L451-L456`, `getMovementSpeed : L1289-L1291`
  - `net/minecraft/entity/LivingEntity.java :: LivingEntity.SPRINTING_SPEED_MODIFIER : L56-L58`, `flyingSpeed : L84`, `getJumpVelocity : L1089-L1091`, `jump : L1093-L1106`, `travel : L1116-L1180`, `tickMovement : L1380-L1437`
  - `net/minecraft/entity/attribute/EntityAttributeInstanceImpl.java :: computeValue : L140-L155`
  - `net/minecraft/entity/Entity.java :: Entity.updateVelocity : L839-L855`
  - `net/minecraft/block/Block.java : L230`, `IceBlock.java : L21`, `PackedIceBlock.java : L10`, `SlimeBlock.java : L17`

```java
// LivingEntity.java : L57, L1089-L1106, L1120-L1180
private static final AttributeModifier SPRINTING_SPEED_MODIFIER =
    new AttributeModifier(SPRINTING_SPEED_BOOST_ID, "Sprinting speed boost", 0.3F, 2).setSerialized(false);

protected float getJumpVelocity() { return 0.42F; }

protected void jump() {
    this.velocityY = this.getJumpVelocity();
    if (this.hasStatusEffect(StatusEffect.JUMP_BOOST)) {
        this.velocityY = this.velocityY + (this.getEffectInstance(StatusEffect.JUMP_BOOST).getAmplifier() + 1) * 0.1F;
    }
    if (this.isSprinting()) {
        float f = this.yaw * (float) (Math.PI / 180.0);
        this.velocityX = this.velocityX - MathHelper.sin(f) * 0.2F;
        this.velocityZ = this.velocityZ + MathHelper.cos(f) * 0.2F;
    }
    this.velocityDirty = true;
}

// travel(float f, float g)  [f = sidewaysSpeed/strafe, g = forwardSpeed]
float k = 0.91F;
if (this.onGround) {
    k = this.world.getBlockState(new BlockPos(
        MathHelper.floor(this.x),
        MathHelper.floor(this.getBoundingBox().minY) - 1,
        MathHelper.floor(this.z)
    )).getBlock().slipperiness * 0.91F;
}
float l = 0.16277136F / (k * k * k);
float h = this.onGround ? this.getMovementSpeed() * l : this.flyingSpeed;
this.updateVelocity(f, g, h);
k = 0.91F;
if (this.onGround) {
    k = this.world.getBlockState(new BlockPos(
        MathHelper.floor(this.x),
        MathHelper.floor(this.getBoundingBox().minY) - 1,
        MathHelper.floor(this.z)
    )).getBlock().slipperiness * 0.91F;
}
...
this.move(this.velocityX, this.velocityY, this.velocityZ);
...
this.velocityY -= 0.08;
this.velocityY *= 0.98F;
this.velocityX *= k;
this.velocityZ *= k;
```

```java
// Entity.java : L839-L855 (MCP moveFlying)
public void updateVelocity(float f, float g, float h) { // f=strafe, g=forward, h=friction/accel
    float i = f * f + g * g;
    if (!(i < 1.0E-4F)) {
        i = MathHelper.sqrt(i);
        if (i < 1.0F) {
            i = 1.0F;
        }
        i = h / i;
        f *= i;
        g *= i;
        float j = MathHelper.sin(this.yaw * (float) Math.PI / 180.0F);
        float k = MathHelper.cos(this.yaw * (float) Math.PI / 180.0F);
        this.velocityX += f * k - g * j;
        this.velocityZ += g * k + f * j;
    }
}
```

- **Exakte Konstanten & Datentypen:**
  - **Block-`slipperiness` (`float`):** Standard (`Block.java:230`) = `0.6F` (Stein, Wolle, Endstone, Holz etc.), `SlimeBlock` = `0.8F`, `IceBlock` / `PackedIceBlock` = `0.98F`.
  - **Reibungsfaktor `k` (`float`):**
    - Luft: `k = 0.91F`
    - Boden: `k = Math.fround(slipperiness * 0.91F)` → Standardblock: `Math.fround(0.6F * 0.91F) = 0.54600006F`; Slime: `0.728F`; Eis: `0.8918F`.
    - Beachte: Der abgefragte Block liegt bei `y = MathHelper.floor(minY) - 1` (`L1123`).
  - **Bewegungsgeschwindigkeit (`GENERIC_MOVEMENT_SPEED`):**
    - Basiswert (`PlayerEntity.java:136`): `0.1F` (als `float` an `setBaseValue(double)` übergeben → `0.10000000149011612` in `double`!).
    - Sprint-Modifier (`LivingEntity.java:57`): `amount = 0.3F` (als `float` → `0.30000001192092896` in `double`), `operation = 2` (`e *= 1.0 + amount`, `EntityAttributeInstanceImpl.java:153-155`).
    - Resultierender `getMovementSpeed()`-Wert (`float`): gehend `0.1F`, sprintend `(float)(0.10000000149011612 * 1.300000011920929) = 0.13F`.
    - Boden-Beschleunigung: $l = \text{fround}(0.16277136\text{f} / \text{fround}(k \cdot k \cdot k))$, $h = \text{fround}(\text{movementSpeed} \cdot l)$.
  - **Luft-Beschleunigung (`flyingSpeed`, MCP `jumpMovementFactor`):**
    - Normal: `field_4006 = 0.02F` (`PlayerEntity.java:114, 451`).
    - Sprintend: `(float)(0.02F + 0.02F * 0.3)` = `0.026F` (`PlayerEntity.java:452-454`).
    - **1-Tick-Verzögerung:** `flyingSpeed` wird in `PlayerEntity.tickMovement()` **nach** `super.tickMovement()` aktualisiert (`L445` vs. `L451-L454`), sodass `travel()` in Tick $T$ den `flyingSpeed` von Ende Tick $T-1$ verwendet!
  - **Springen & Cooldown:**
    - Vertikaler Impuls: `0.42F` (`LivingEntity.java:1090`), in `velocityY` (`double`) gesetzt (`0.41999998688697815`).
    - Sprint-Jump-Boost (`L1099-L1103`): `f = Math.fround(yaw * Math.fround(Math.PI / 180.0))` → `velocityX -= MathHelper.sin(f) * 0.2F`, `velocityZ += MathHelper.cos(f) * 0.2F`.
    - `jumpingCooldown` (MCP `jumpTicks`): wird beim Sprung auf **`10`** gesetzt (`L1433`), jeden Tick um `1` dekrementiert (`L1381`), und sofort auf **`0`** zurückgesetzt, sobald `jumping == false` (Space losgelassen, `L1436`).
  - **Gravitation & Drag:**
    - `velocityY -= 0.08` (`double`, `L1175`)
    - `velocityY *= 0.98F` (**`float` `0.98F`** verbreitert zu `double` `0.9800000190734863`, `L1178`!)
    - `velocityX *= k; velocityZ *= k;` (`k` ist `float` verbreitert zu `double`, `L1179-L1180`).
  - **Velocity-Cutoff (`LivingEntity.java:1400-L1410`):**
    - `if (Math.abs(this.velocityX) < 0.005) this.velocityX = 0.0;` (identisch für `velocityY` und `velocityZ`, Typ `double`, **vor** `jump()` und `travel()`).
- **TypeScript-Portierungs-Hinweise:**
  - `0.98F` (`Math.fround(0.98)`) statt `0.98` bei vertikalem Drag verwenden – über 12 Sprung-Ticks akkumuliert sich sonst ein messbarer Höhenfehler.
  - In `Entity.updateVelocity` beachten, dass `MathHelper.sin(yaw * (float)Math.PI / 180.0F)` in Java links-assoziativ als `Math.fround(Math.fround(yaw * Math.fround(Math.PI)) / 180.0)` ausgewertet wird, während `LivingEntity.jump` `yaw * (float)(Math.PI / 180.0)` nutzt (`Math.fround(yaw * Math.fround(Math.PI / 180.0))`).

---

## 4. Sneak-Edge-Clipping & AABB-Kollision (Fast-Bridging)

### 4.1 Exakte `isSneaking()`-Edge-Prevention-Logik
- **Fundstelle:** `net/minecraft/entity/Entity.java :: Entity.move : L395-L442`

```java
// Entity.java : L395-L442
double g = velocityX;
double h = velocityY;
double i = velocityZ;
boolean bl = this.onGround && this.isSneaking() && this instanceof PlayerEntity;
if (bl) {
    double j;
    for (j = 0.05; velocityX != 0.0 && this.world.doesBoxCollide(this, this.getBoundingBox().offset(velocityX, -1.0, 0.0)).isEmpty(); g = velocityX) {
        if (velocityX < j && velocityX >= -j) {
            velocityX = 0.0;
        } else if (velocityX > 0.0) {
            velocityX -= j;
        } else {
            velocityX += j;
        }
    }

    for (; velocityZ != 0.0 && this.world.doesBoxCollide(this, this.getBoundingBox().offset(0.0, -1.0, velocityZ)).isEmpty(); i = velocityZ) {
        if (velocityZ < j && velocityZ >= -j) {
            velocityZ = 0.0;
        } else if (velocityZ > 0.0) {
            velocityZ -= j;
        } else {
            velocityZ += j;
        }
    }

    for (; velocityX != 0.0 && velocityZ != 0.0 && this.world.doesBoxCollide(this, this.getBoundingBox().offset(velocityX, -1.0, velocityZ)).isEmpty(); i = velocityZ) {
        if (velocityX < j && velocityX >= -j) {
            velocityX = 0.0;
        } else if (velocityX > 0.0) {
            velocityX -= j;
        } else {
            velocityX += j;
        }

        g = velocityX;
        if (velocityZ < j && velocityZ >= -j) {
            velocityZ = 0.0;
        } else if (velocityZ > 0.0) {
            velocityZ -= j;
        } else {
            velocityZ += j;
        }
    }
}
```

- **Kritische Details für 1:1 Fast-Bridging:**
  - Bedingung: `this.onGround && this.isSneaking() && this instanceof PlayerEntity` (`L398`). (In der Luft greift Sneak-Edge-Clipping **nicht**!)
  - Schrittweite: `j = 0.05` (`double`, `L401`).
  - Vertikaler Prüf-Offset: **`-1.0` (`double`)** (`offset(..., -1.0, ...)`). Es wird geprüft, ob die um `1.0` Block nach unten verschobene Spieler-AABB mit irgendeiner Block-Kollisionsbox überlappt (`doesBoxCollide(...).isEmpty()`).
  - Strenge Reihenfolge der 3 `for`-Schleifen:
    1. **Nur X** (`offset(velocityX, -1.0, 0.0)`), aktualisiert in jedem Schritt `g = velocityX`.
    2. **Nur Z** (`offset(0.0, -1.0, velocityZ)`), aktualisiert in jedem Schritt `i = velocityZ`.
    3. **X + Z gemeinsam** (`offset(velocityX, -1.0, velocityZ)`), reduziert **beide** Achsen gleichzeitig um `0.05` und aktualisiert `g = velocityX` sowie `i = velocityZ`!
  - **Velocity-Erhalt an der Kante (ENTSCHEIDEND!):** Weil die Schleifen die gespeicherten Original-Deltas `g` und `i` laufend auf die gekürzten `velocityX`/`velocityZ` nachziehen (`g = velocityX`, `i = velocityZ`), greift am Ende von `Entity.move()` **weder** `horizontalCollision = (g != velocityX || i != velocityZ)` (`L548`) **noch** das Nullsetzen `if (g != velocityX) this.velocityX = 0.0` (`L566-L572`)! Deine gespeicherte Geschwindigkeit bleibt an der Blockkante erhalten und wird nur durch die normale Bodenreibung (`* 0.546F`) abgebremst.

### 4.2 Allgemeine AABB-Kollisionsauflösung & `stepHeight`
- **Fundstellen:**
  - `net/minecraft/entity/Entity.java :: Entity.move : L444-L576`, `updateSubmergedInWaterState : L638-L642`
  - `net/minecraft/util/math/Box.java :: Box.method_589 (Y) : L115-L133`, `method_583 (X) : L95-L113`, `method_594 (Z) : L135-L153`
  - `net/minecraft/block/Block.java :: Block.setEntityVelocity : L1421-L1423`

- **Exakte Reihenfolge in `Entity.move()`:**
  1. Sammle alle kollidierenden Block-AABBs innerhalb `getBoundingBox().stretch(velocityX, velocityY, velocityZ)` (`L444`). Speichere Original-AABB `box = getBoundingBox()` (`L445`).
  2. **Y-Achse auflösen** (`L447-L451`): für jede `box2` in `list`: `velocityY = box2.method_589(bb, velocityY)` → verschiebe BB um `(0, velocityY, 0)`.
  3. Speichere `bl2 = this.onGround || (h != velocityY && h < 0.0)` (`L452`, war am Boden oder ist gerade gelandet).
  4. **X-Achse auflösen** (`L454-L458`): `velocityX = box3.method_583(bb, velocityX)` → verschiebe BB um `(velocityX, 0, 0)`.
  5. **Z-Achse auflösen** (`L460-L464`): `velocityZ = box3.method_594(bb, velocityZ)` → verschiebe BB um `(0, 0, velocityZ)`.
  6. **Step-Up (`stepHeight = 0.6F`, `L465-L543`):** Falls `stepHeight > 0.0F && bl2 && (g != velocityX || i != velocityZ)`:
     - Setzt BB auf Ausgangs-`box` zurück, testet Hochsteigen um `stepHeight = 0.6F` mit 2 Varianten (`box5` mit gestretchtem Y-Check vs. `box10` mit ungestretchtem Y-Check), wählt die horizontal weiter kommende (`t > u`), schiebt danach wieder um `-n` / `-q` nach unten auf den Stufenblock und behält das Step-Up-Ergebnis nur, falls es horizontal weiter war als der normale Pfad (`!(k*k + m*m >= velocityX*velocityX + velocityZ*velocityZ)`).
  7. **Position aus BB zurückschreiben** (`L547` → `L638-L642`): `x = (minX + maxX) / 2.0`, `y = minY`, `z = (minZ + maxZ) / 2.0`.
  8. **Kollisions-Flags & Velocity-Reset** (`L548-L576`):
     - `horizontalCollision = (g != velocityX || i != velocityZ)`
     - `verticalCollision = (h != velocityY)`
     - `onGround = verticalCollision && h < 0.0`
     - `if (g != velocityX) this.velocityX = 0.0;`
     - `if (i != velocityZ) this.velocityZ = 0.0;`
     - `if (h != velocityY) block.setEntityVelocity(this.world, this);` → Standard `Block.java:1422`: `entity.velocityY = 0.0;`.
- **TypeScript-Portierungs-Hinweis:**
  - Unbedingt `double` (normale JS `number`) für alle AABB-Koordinaten und `Box.method_583/589/594` verwenden. Strikt `Y → X → Z` einhalten (nicht `X → Z → Y`)!
  - In `Box.method_583/589/594` beachten, dass exakte Berührung (`<=` / `>=`) bei den orthogonalen Achsen **keine** Kollision auslöst (`!(box.maxX <= this.minX) && !(box.minX >= this.maxX)`), wohl aber auf der Bewegungsachse (`box.maxY <= this.minY`).

---

## 5. Block-Placement, Raycast & Right-Click-Timing

### 5.1 `blockPlaceDelay` (`rightClickDelayTimer`) & Hohe CPS
- **Fundstellen:**
  - `net/minecraft/client/MinecraftClient.java :: MinecraftClient.doUse : L1197-L1242`, `tick : L1310-L1312, L1600-L1611`

```java
// MinecraftClient.java : L1199, L1310-L1312, L1600-L1611
private void doUse() {
    if (!this.interactionManager.isBreakingBlock()) {
        this.blockPlaceDelay = 4;
        ...
    }
}
// In tick():
if (this.blockPlaceDelay > 0) {
    this.blockPlaceDelay--;
}
...
while (this.options.useKey.wasPressed()) {
    this.doUse();
}
...
if (this.options.useKey.isPressed() && this.blockPlaceDelay == 0 && !this.player.isUsingItem()) {
    this.doUse();
}
```

- **Exaktes Timing-Verhalten:**
  - `blockPlaceDelay` wird bei jedem `doUse()` auf **`4`** (`int`) gesetzt und am Anfang jedes Ticks um `1` dekrementiert.
  - **Gehaltener Rechtsklick (`useKey.isPressed()`):** `L1609` prüft `this.blockPlaceDelay == 0` → platziert alle **4 Ticks** (= **5 Blöcke/Sekunde**, alle 200 ms).
  - **Einzelne Klicks / hohe CPS (`useKey.wasPressed()`):** `L1600-L1602` hat **KEINE** `blockPlaceDelay == 0`-Prüfung! Jeder einzelne Rechtsklick löst `doUse()` sofort aus – selbst mehrfach innerhalb eines einzigen 50-ms-Ticks (Drag-Click / Butterfly-Click > 20 CPS)!
  - **Blockade während Block-Breaking:** `if (!this.interactionManager.isBreakingBlock())` (`L1198`) verhindert Platzieren, solange LMB aktiv einen Block abbaut.

### 5.2 Block-Reach, Raycast-Startpunkt & Voxel-DDA (`World.rayTrace`)
- **Fundstellen:**
  - `net/minecraft/client/network/ClientPlayerInteractionManager.java :: getReachDistance : L242-L244`
  - `net/minecraft/entity/Entity.java :: getRotationVector : L996-L1012`, `getCameraPosVec : L1015-L1024`, `rayTrace : L1027-L1032`
  - `net/minecraft/world/World.java :: World.rayTrace : L617-L743`
  - `net/minecraft/block/Block.java :: Block.rayTrace : L922-L1010`
  - `net/minecraft/util/math/Vec3d.java :: lerpForZ : L111-L121`

```java
// ClientPlayerInteractionManager.java : L242-L244
public float getReachDistance() {
    return this.gameMode.isCreative() ? 5.0F : 4.5F;
}

// Entity.java : L1006-L1032
protected final Vec3d getRotationVector(float pitch, float yaw) {
    float f = MathHelper.cos(-yaw * (float) (Math.PI / 180.0) - (float) Math.PI);
    float g = MathHelper.sin(-yaw * (float) (Math.PI / 180.0) - (float) Math.PI);
    float h = -MathHelper.cos(-pitch * (float) (Math.PI / 180.0));
    float i = MathHelper.sin(-pitch * (float) (Math.PI / 180.0));
    return new Vec3d(g * h, i, f * h);
}
public Vec3d getCameraPosVec(float tickDelta) {
    if (tickDelta == 1.0F) {
        return new Vec3d(this.x, this.y + this.getEyeHeight(), this.z);
    } else {
        double d = this.prevX + (this.x - this.prevX) * tickDelta;
        double e = this.prevY + (this.y - this.prevY) * tickDelta + this.getEyeHeight();
        double f = this.prevZ + (this.z - this.prevZ) * tickDelta;
        return new Vec3d(d, e, f);
    }
}
public BlockHitResult rayTrace(double maxDistance, float tickDelta) {
    Vec3d vec3d = this.getCameraPosVec(tickDelta);
    Vec3d vec3d2 = this.getRotationVector(tickDelta);
    Vec3d vec3d3 = vec3d.add(vec3d2.x * maxDistance, vec3d2.y * maxDistance, vec3d2.z * maxDistance);
    return this.world.rayTrace(vec3d, vec3d3, false, false, true);
}
```

- **Exakte Parameter:**
  - **Block-Reach:** `4.5F` (Survival/Adventure), `5.0F` (Creative).
  - **Startpunkt:** `(x, y + getEyeHeight(), z)` → `y + 1.62F` stehend, **`y + 1.54F` sneakend**! (Beim Fast-Bridging ändert das Sneaken den Raycast-Ursprung sofort um `-0.08F`!)
  - **DDA-Traverse (`World.rayTrace`):** Maximal **`200`** Voxel-Schritte (`int o = 200; while (o-- >= 0)`, `L638-L640`). Bei `-0.0` wird der Parameter auf `-1.0E-4` (`double`, `L697-L707`) korrigiert.
  - **Block-Schnitt (`Block.rayTrace`):** Schneidet das Strahlsegment gegen die 6 Ebenen der Block-AABB mittels `Vec3d.lerpForX/Y/Z` (Epsilon: `delta * delta < 1.0E-7F`, `Vec3d.java:115`), wählt den nächstgelegenen Schnittpunkt (`start.squaredDistanceTo(...)`) und weist die entsprechende `Direction` (`WEST`, `EAST`, `DOWN`, `UP`, `NORTH`, `SOUTH`) zu.
  - Da `rayTrace` mit `bl3 = true` (`returnLastUncollidableBlock`) aufgerufen wird, liefert ein Schuss ins Leere ein `BlockHitResult` vom Typ `MISS` (kein `null`).

### 5.3 Block-Platzierbarkeitsprüfung & Kollision mit Spieler-Hitbox
- **Fundstellen:**
  - `net/minecraft/client/network/ClientPlayerInteractionManager.java :: onRightClick : L275-L314`
  - `net/minecraft/item/BlockItem.java :: use : L31-L67`, `canPlaceItemBlock : L102-L111`
  - `net/minecraft/world/World.java :: canBlockBePlaced : L2244-L2254`, `hasEntityIn : L1388-L1399`
  - `net/minecraft/entity/LivingEntity.java :: LivingEntity.<init> : L124`

```java
// BlockItem.java : L31-L45, L102-L111
if (!block.isReplaceable(world, pos)) {
    pos = pos.offset(direction);
}
...
else if (world.canBlockBePlaced(this.block, pos, false, direction, null, itemStack)) {
    ...
    world.setBlockState(pos, blockState2, 3);
}

// World.java : L2244-L2254, L1388-L1399
public boolean canBlockBePlaced(Block block, BlockPos pos, boolean bl, Direction direction, Entity entity, ItemStack item) {
    Block block2 = this.getBlockState(pos).getBlock();
    Box box = bl ? null : block.getCollisionBox(this, pos, block.getDefaultState());
    if (box != null && !this.hasEntityIn(box, entity)) {
        return false;
    } else {
        return block2.getMaterial() == Material.DECORATION && block == Blocks.ANVIL
            ? true
            : block2.getMaterial().isReplaceable() && block.canBeReplaced(this, pos, direction, item);
    }
}

public boolean hasEntityIn(Box box, Entity except) {
    List<Entity> list = this.getEntitiesIn(null, box);
    for (int i = 0; i < list.size(); i++) {
        Entity entity = (Entity)list.get(i);
        if (!entity.removed && entity.inanimate && entity != except && (except == null || except.vehicle != entity && except.rider != entity)) {
            return false;
        }
    }
    return true;
}
```

- **Exakte Logik:**
  1. Ist der getroffene Block nicht ersetzbar (z. B. Stein/Wolle), wird die Zielposition per `pos = pos.offset(direction)` seitlich an die getroffene Blockfläche angesetzt (`BlockItem.java:34-36`).
  2. `world.canBlockBePlaced(this.block, pos, false, direction, null, itemStack)` ruft `hasEntityIn(blockBox, null)` auf (`except == null` → **der platzierende Spieler selbst wird mitgeprüft!**).
  3. Da `LivingEntity.<init>` `this.inanimate = true` (`LivingEntity.java:124`, MCP `preventEntitySpawning`) setzt, schlägt die Platzierung fehl, sobald die neue Block-AABB `[x, y, z]..[x+1, y+1, z+1]` die Spieler-AABB strikt schneidet (`Box.intersects`, striktes `<` / `>`, `Box.java:155-161`).
  4. **Klick ins Leere:** Bei `result.type == BlockHitResult.Type.MISS` greift im `switch` von `doUse()` kein `case BLOCK`, sodass `bl = true` bleibt und ggf. `interactItem` (z. B. Schwert-Blocken / Essen) ausgeführt wird (`MinecraftClient.java:1205-1240`).

---

## 6. PvP, Hit-Registration, Knockback, Hit-Slowdown & W-Tap / Sprint-Reset

### 6.1 `attackCooldown` (`leftClickCounter`, 1.8.9 Miss-Penalty)
- **Fundstellen:**
  - `net/minecraft/client/MinecraftClient.java :: handleBlockBreaking : L1149-L1166`, `doAttack : L1168-L1195`, `tick : L1341-L1343, L1416-L1418, L1596-L1598, L1613`
  - `net/minecraft/client/network/ClientPlayerInteractionManager.java :: hasLimitedAttackSpeed : L395-L397`

```java
// MinecraftClient.java : L1149-L1152, L1168-L1195
private void handleBlockBreaking(boolean breaking) {
    if (!breaking) {
        this.attackCooldown = 0;
    }
    ...
}

private void doAttack() {
    if (this.attackCooldown <= 0) {
        this.player.swingHand();
        if (this.result == null) {
            if (this.interactionManager.hasLimitedAttackSpeed()) {
                this.attackCooldown = 10;
            }
        } else {
            switch (this.result.type) {
                case ENTITY:
                    this.interactionManager.attackEntity(this.player, this.result.entity);
                    break;
                case BLOCK:
                    BlockPos blockPos = this.result.getBlockPos();
                    if (this.world.getBlockState(blockPos).getBlock().getMaterial() != Material.AIR) {
                        this.interactionManager.attackBlock(blockPos, this.result.direction);
                        break;
                    }
                case MISS:
                default:
                    if (this.interactionManager.hasLimitedAttackSpeed()) {
                        this.attackCooldown = 10;
                    }
            }
        }
    }
}
```

- **Exakte Miss-Penalty-Mechanik (oft falsch implementiert!):**
  - `hasLimitedAttackSpeed()` ist `!gameMode.isCreative()` (`ClientPlayerInteractionManager.java:396`).
  - Bei `MISS` (oder `result == null` oder Luft-Block) wird `attackCooldown = 10` gesetzt (`L1174, L1190`). Solange `attackCooldown > 0`, wird `doAttack()` komplett übersprungen (`L1169`).
  - Bei geöffnetem GUI wird `attackCooldown = 10000` gesetzt (`L1127, L1342`).
  - Jeden Tick wird `attackCooldown` bei `> 0` um `1` dekrementiert (`L1416-L1418`).
  - **KRITISCHE 1.8.9-BESONDERHEIT (`L1150-L1152` & `L1613`):** Am Ende der Input-Phase ruft `tick()` immer `handleBlockBreaking(currentScreen == null && options.attackKey.isPressed() && focused)` auf. Ist LMB in diesem Moment **nicht** gedrückt (`breaking == false`), setzt `handleBlockBreaking` sofort **`this.attackCooldown = 0`**!
    - Ein einzelner kurzer Miss-Klick (Press + Release im selben Tick) blockiert also weitere Klicks im selben Tick nach dem Miss, wird aber am Ende des Ticks durch `handleBlockBreaking(false)` zurückgesetzt!
    - Bleibt LMB jedoch über eine Tick-Grenze gedrückt (oder bei schnellem Klicken, während LMB am Ende von `Mouse.next()` noch unten ist), bleibt `attackCooldown = 10` aktiv, bis entweder 10 Ticks vergehen oder LMB losgelassen wird.

### 6.2 Entity-Reach & Hitbox-Expansion (`getMouseOver` / `updateTargetedEntity`)
- **Fundstellen:**
  - `net/minecraft/entity/Entity.java :: getTargetingMargin : L1390-L1392`
  - `net/minecraft/client/render/GameRenderer.java :: updateTargetedEntity : L335-L423`
  - `net/minecraft/client/network/ClientPlayerInteractionManager.java :: hasExtendedReach : L403-L405`
  - `net/minecraft/server/network/ServerPlayNetworkHandler.java :: onPlayerInteractEntity : L708-L714`

```java
// Entity.java : L1390-L1392
public float getTargetingMargin() {
    return 0.1F;
}

// GameRenderer.java : L341-L418 (gekürzt)
double d = this.client.interactionManager.getReachDistance(); // 4.5F Survival, 5.0F Creative
this.client.result = entity.rayTrace(d, tickDelta);
double e = d;
Vec3d vec3d = entity.getCameraPosVec(tickDelta);
boolean bl = false;
if (this.client.interactionManager.hasExtendedReach()) {
    d = 6.0;
    e = 6.0;
} else {
    if (d > 3.0) { bl = true; }
}
if (this.client.result != null) {
    e = this.client.result.pos.distanceTo(vec3d);
}
...
for (int j = 0; j < list.size(); j++) {
    Entity entity2 = (Entity)list.get(j);
    float h = entity2.getTargetingMargin(); // 0.1F
    Box box = entity2.getBoundingBox().expand(h, h, h);
    BlockHitResult blockHitResult = box.method_585(vec3d, vec3d3);
    ...
}
if (this.targetedEntity != null && bl && vec3d.distanceTo(vec3d4) > 3.0) {
    this.targetedEntity = null;
    this.client.result = new BlockHitResult(BlockHitResult.Type.MISS, vec3d4, null, new BlockPos(vec3d4));
}
if (this.targetedEntity != null && (g < e || this.client.result == null)) {
    this.client.result = new BlockHitResult(this.targetedEntity, vec3d4);
}
```

- **Exakte Werte & Unterschiede zu Block-Raycast:**
  - **Hitbox-Expansion:** Jede anvisierbare Entity-AABB wird um **`0.1F`** in alle 6 Richtungen erweitert (`box.expand(0.1F, 0.1F, 0.1F)` → Spieler-Ziel-Hitbox ist effektiv **`0.8 × 2.0 × 0.8`** statt `0.6 × 1.8 × 0.6`!).
  - **Distanz-Berechnung:** Distanz wird von der **Augenposition** `vec3d` zum **Schnittpunkt auf der expandierten AABB** `vec3d4` gemessen (`vec3d.distanceTo(vec3d4)`). Befindet sich die Augenposition *innerhalb* der expandierten AABB (`box.contains(vec3d)`), gilt Distanz `0.0`.
  - **Reach-Limits:**
    - Client Survival: Block-Reach = **`4.5`** (`4.5F`), Entity-Reach = **`3.0`** (`double`).
    - Client Creative: Block-Reach = **`5.0`** (`5.0F`), Entity-Reach = **`6.0`** (`double`).
    - **1.8.9-Quirk (`L408-L411`):** Steht im Survival eine Entity zwischen `3.0` und `4.5` Blöcken im Strahl vor einem Block, wird `targetedEntity = null` gesetzt **und** `client.result` auf `MISS` überschrieben (die Entity blockiert also auch den Block-Raycast!).
    - Server-Validierung (`ServerPlayNetworkHandler.java:708-714`): `squaredDistanceTo(entity) < 36.0` (6.0 Blöcke) bei Sichtlinie (`canSee`), sonst `< 9.0` (3.0 Blöcke).

### 6.3 Invulnerability / Hurt-Timer (`timeUntilRegen`)
- **Fundstellen:**
  - `net/minecraft/entity/LivingEntity.java :: defaultMaxHealth : L75`, `baseTick : L228-L234`, `damage : L634-L648`
  - `net/minecraft/entity/player/ServerPlayerEntity.java :: tick : L206-L208`

```java
// LivingEntity.java : L75, L228-L234, L634-L648
public int defaultMaxHealth = 20; // MCP: maxHurtResistantTime
...
if (this.hurtTime > 0) { this.hurtTime--; }
if (this.timeUntilRegen > 0 && !(this instanceof ServerPlayerEntity)) {
    this.timeUntilRegen--;
}
...
boolean bl = true;
if (this.timeUntilRegen > this.defaultMaxHealth / 2.0F) { // > 10.0F (also 11..20)
    if (amount <= this.field_6778) { // amount <= lastDamage
        return false;
    }
    this.applyDamage(source, amount - this.field_6778);
    this.field_6778 = amount;
    bl = false;
} else {
    this.field_6778 = amount;
    this.timeUntilRegen = this.defaultMaxHealth; // = 20
    this.applyDamage(source, amount);
    this.hurtTime = this.maxHurtTime = 10;
}
```

- **Exaktes Verhalten:**
  - `defaultMaxHealth = 20` (`int`, MCP `maxHurtResistantTime`). Schwelle: `defaultMaxHealth / 2.0F = 10.0F`.
  - Ein voller Treffer setzt `timeUntilRegen = 20` und `hurtTime = maxHurtTime = 10`.
  - In den nächsten **10 Ticks** (`timeUntilRegen` in `{20, 19, ..., 11}`, d. h. **500 ms**):
    - `amount <= lastDamage` (`field_6778`): Treffer wird komplett ignoriert (`return false`).
    - Bei `amount > lastDamage` zählt nur die Differenz. `LivingEntity.damage` aktualisiert `lastDamage` und überspringt bei `bl = false` den Basisimpuls und beide Timer-Resets. Die Methode gibt aber `true` zurück. Daher wendet `PlayerEntity.attack` bei `i > 0` den zusätzlichen Sprint- oder Verzauberungsimpuls und die Abbremsung an (L966–973).
  - Sobald `timeUntilRegen <= 10` (10 Ticks nach dem letzten vollen Treffer): Nächster Treffer geht wieder voll durch (`bl = true`, voller Schaden + Knockback + Reset auf `20`).
  - Dekrementierung: bei `ServerPlayerEntity` in `ServerPlayerEntity.tick()` (`L206-L208`), bei allen anderen `LivingEntity` in `LivingEntity.baseTick()` (`L232-L234`).

### 6.4 Exakte Knockback-Formel & Hit-Slowdown

Auf ebenem Boden startet der ruhende Spieler mit `motionY = -0.08 * 0.98F` aus dem letzten Tick. Ein Treffer hebt ihn ohne Eingaben um 0,964793 Blöcke, ein Sprinttreffer um 1,485085. Bei aufsteigenden Zielen greift zuerst die Grenze von `0.4F`. Der zusätzliche Impuls von `0.1` folgt danach. Die entsprechenden 40-Tick-Spuren erzeugt das unabhängige Java-Programm in `scripts/mc189_oracle/`. Die Tests lesen ausschließlich die festen Daten in `mc189_golden_traces.json`.

- **Fundstellen:**
  - `net/minecraft/entity/LivingEntity.java :: damage : L675-L685`, `method_6109 (knockBack) : L759-L774`
  - `net/minecraft/entity/player/PlayerEntity.java :: attack : L926-L974`
  - `net/minecraft/entity/Entity.java :: addVelocity : L976-L981`
  - `net/minecraft/entity/player/OtherClientPlayerEntity.java :: damage : L37-L39`

```java
// LivingEntity.java : L675-L685 (Vorbereitung des Richtungsvektors)
double d = entity.x - this.x;
double e;
for (e = entity.z - this.z; d * d + e * e < 1.0E-4; e = (Math.random() - Math.random()) * 0.01) {
    d = (Math.random() - Math.random()) * 0.01;
}
this.knockbackVelocity = (float)(MathHelper.atan2(e, d) * 180.0 / (float) Math.PI - this.yaw);
this.method_6109(entity, amount, d, e);

// LivingEntity.java : L759-L774 (MCP knockBack)
public void method_6109(Entity entity, float f, double d, double e) {
    if (!(this.random.nextDouble() < this.initializeAttribute(EntityAttributes.GENERIC_KNOCKBACK_RESISTANCE).getValue())) {
        this.velocityDirty = true;
        float g = MathHelper.sqrt(d * d + e * e);
        float h = 0.4F;
        this.velocityX /= 2.0;
        this.velocityY /= 2.0;
        this.velocityZ /= 2.0;
        this.velocityX -= d / g * h;
        this.velocityY += h;
        this.velocityZ -= e / g * h;
        if (this.velocityY > 0.4F) {
            this.velocityY = 0.4F;
        }
    }
}

// PlayerEntity.java : L938-L941, L966-L973
i += EnchantmentHelper.getKnockback(this);
if (this.isSprinting()) {
    i++;
}
...
boolean bl3 = entity.damage(DamageSource.player(this), f);
if (bl3) {
    if (i > 0) {
        entity.addVelocity(
            -MathHelper.sin(this.yaw * (float) Math.PI / 180.0F) * i * 0.5F,
            0.1,
            MathHelper.cos(this.yaw * (float) Math.PI / 180.0F) * i * 0.5F
        );
        this.velocityX *= 0.6;
        this.velocityZ *= 0.6;
        this.setSprinting(false);
    }
}
```

- **Schrittweise Berechnung:**
  1. **Standard-Knockback (`LivingEntity.method_6109`, nur wenn `bl == true`):**
     - Richtungsvektor vom Opfer zum Angreifer: $d = x_{\text{att}} - x_{\text{vic}}$, $e = z_{\text{att}} - z_{\text{vic}}$. Falls $d^2 + e^2 < 10^{-4}$, zufällige Richtung $(\text{rand}-\text{rand}) \cdot 0.01$.
     - $g = \text{fround}(\sqrt{d^2 + e^2})$ (`float`), $h = 0.4\text{F}$.
     - Bestehende Velocity halbieren: $v_x \leftarrow v_x / 2.0$, $v_y \leftarrow v_y / 2.0$, $v_z \leftarrow v_z / 2.0$.
     - Impuls addieren (weg vom Angreifer):
       $$v_x \leftarrow v_x - \frac{d}{g} \cdot 0.4\text{F}, \quad v_y \leftarrow \min\!\left(v_y + 0.4\text{F},\; 0.4\text{F}\right), \quad v_z \leftarrow v_z - \frac{e}{g} \cdot 0.4\text{F}$$
  2. **Sprint- & Knockback-Verzauberungs-Bonus (`PlayerEntity.attack`):**
     - $i = \text{kbEnchantLevel} + (\text{isSprinting()} \mathbin{?} 1 : 0)$ (`int`).
     - Bei `bl3 == true && i > 0` wird **additiv** nach dem Standard-KB (also **ohne** den `0.4F`-Y-Cap!) addiert:
       $$\Delta v_x = -\sin(\text{yaw}_{\text{rad}}) \cdot i \cdot 0.5\text{F}, \quad \Delta v_y = 0.1\text{ (double)}, \quad \Delta v_z = +\cos(\text{yaw}_{\text{rad}}) \cdot i \cdot 0.5\text{F}$$
     - Ein stehendes Opfer am Boden ($v_y = 0$) erhält durch einen Sprint-Hit also insgesamt $v_y = 0.4\text{F} + 0.1 = \mathbf{0.50000000596}$!
  3. **Hit-Slowdown des Angreifers (`PlayerEntity.attack:L970-L972`):**
     - Nur wenn `bl3 == true && i > 0`: `attacker.velocityX *= 0.6`, `attacker.velocityZ *= 0.6`, `attacker.setSprinting(false)`.
     - **Multiplayer-Client-Detail (`OtherClientPlayerEntity.java:37-39`):** `OtherClientPlayerEntity.damage()` gibt auf dem Client **immer `true`** zurück! Deshalb löst der Angreifer-Client bei **jedem** Klick auf einen anderen Spieler (auch während dessen 10-Tick-Invulnerability!) lokal `* 0.6` und `setSprinting(false)` aus, während bei Mobs `LivingEntity.damage()` wegen `if (this.world.isClient) return false;` (`L619-L620`) keinen Client-Hit-Slowdown auslöst!

### 6.5 W-Tap, S-Tap, Shift-Tap & Block-Hit Sprint-Reset (vollständiger Code-Beweis)
- **Fundstellen:**
  - `net/minecraft/entity/player/ClientPlayerEntity.java :: sendMovementPackets : L125-L135`, `tickMovement : L540-L582`
  - `net/minecraft/entity/player/PlayerEntity.java :: attack : L939-L941, L968-L973`
  - `net/minecraft/server/network/ServerPlayNetworkHandler.java :: onClientCommand : L666-L699`, `onPlayerInteractEntity : L719-L727`
  - `net/minecraft/network/packet/c2s/play/ClientCommandC2SPacket.java :: Mode : L57-L65`

```java
// ClientPlayerEntity.java : L125-L135 (MCP onUpdateWalkingPlayer)
public void sendMovementPackets() {
    boolean bl = this.isSprinting();
    if (bl != this.lastSprinting) {
        if (bl) {
            this.networkHandler.sendPacket(new ClientCommandC2SPacket(this, ClientCommandC2SPacket.Mode.START_SPRINTING));
        } else {
            this.networkHandler.sendPacket(new ClientCommandC2SPacket(this, ClientCommandC2SPacket.Mode.STOP_SPRINTING));
        }
        this.lastSprinting = bl;
    }
    ...
}

// ServerPlayNetworkHandler.java : L676-L681
case START_SPRINTING:
    this.player.setSprinting(true);
    break;
case STOP_SPRINTING:
    this.player.setSprinting(false);
    break;
```

- **Exakter Mechanismus (Warum ohne W-Tap der 2. Hit keinen Sprint-KB hat):**
  1. **Ausgangslage (Tick $T$):** Spieler sprintet mit gehaltener Sprint-Taste (Ctrl/ToggleSprint) + `W`. Client `isSprinting = true`, `lastSprinting = true`, Server `serverPlayer.isSprinting = true`.
  2. **Hit 1 in Tick $T$ (`MinecraftClient.tick()` L1597):**
     - Client sendet `PlayerInteractEntityC2SPacket(ATTACK)`. Der Server führt `serverPlayer.attack(target)` aus: `i = 1` (voller Sprint-KB!), danach setzt der Server **`serverPlayer.setSprinting(false)`** (`PlayerEntity.java:972`).
     - Auf dem Client setzt `player.attack(target)` ebenfalls **`clientPlayer.setSprinting(false)`** (`L972`).
  3. **Noch im selben Tick $T$ (`world.tickEntities()` → `ClientPlayerEntity.tickMovement()`, L571-L578):**
     - Hält der Spieler `W` + Sprint-Taste durchgängig gedrückt, greift sofort `if (!isSprinting() && movementForward >= 0.8F && ... && sprintKey.isPressed()) setSprinting(true);`!
     - Gleich danach läuft `sendMovementPackets()` (`L126-L135`): `bl` (`true`) `!= lastSprinting` (`true`) ist **`false`** → **ES WIRD KEIN `START_SPRINTING`-PAKET GESENDET!**
     - **Folge:** Client- und Server-Sprint-Status desynchronisieren. Der Server bleibt bei `serverPlayer.isSprinting() == false` → **Hit 2 hat `i = 0` (kein Sprint-Knockback-Bonus!).**
  4. **Lösung durch Sprint-Reset (muss zwischen Hit 1 und Hit 2, also im 10-Tick-Fenster `timeUntilRegen > 10`, passieren):**
     - **Phase 1 (≥ 1 Tick `movementForward < 0.8F`):** Spieler lässt `W` los (`0.0F`, **W-Tap**), tippt zusätzlich `S` an (`W+S = 0.0F`, **S-Tap**), sneakt kurz (`0.3F`, **Shift-Tap**) oder blockt kurz mit dem Schwert (`0.2F`, **Block-Hit**).
       - In diesem Tick setzt `tickMovement()` `isSprinting = false` (`L580`), und `sendMovementPackets()` erkennt `false != lastSprinting (true)` → sendet **`STOP_SPRINTING`** und setzt **`lastSprinting = false`**!
     - **Phase 2 (≥ 1 Tick vor Hit 2 wieder `movementForward >= 0.8F` + Sprint):** Spieler drückt `W` wieder (bzw. lässt `S`/Sneak/RMB los, bei gehaltener Sprint-Taste oder Double-Tap-W).
       - `tickMovement()` setzt `isSprinting = true`, und `sendMovementPackets()` erkennt `true != lastSprinting (false)` → sendet **`START_SPRINTING`** und setzt **`lastSprinting = true`**!
       - Server empfängt `START_SPRINTING` (`ServerPlayNetworkHandler.java:676-678`) → `serverPlayer.setSprinting(true)`.
     - **Ergebnis:** Hit 2 (ab Tick $T + 10$) sieht serverseitig wieder `isSprinting() == true` → **`i = 1` → voller Sprint-Knockback-Bonus!**
  - *(Hinweis bei Einzelspieler/Trainingssimulation ohne echtes Netzwerk: Um 1.8.9-PvP 1:1 abzubilden, MUSS die Simulation das serverseitige `serverSprintState`-Flag getrennt vom Client-`isSprinting` führen und es exakt wie `sendMovementPackets()` nur bei Flankenwechsel von `lastSprinting` synchronisieren!)*

### 6.6 Crit-Bedingungen & Block-Hit (Schwert-Blocken)
- **Fundstellen:**
  - `net/minecraft/entity/player/PlayerEntity.java :: attack : L944-L955`, `method_2611 (isBlocking) : L183-L185`, `applyDamage : L830-L835`
  - `net/minecraft/item/SwordItem.java :: getUseAction : L72-L74`, `getMaxUseTime : L77-L79`, `onStartUse : L82-L85`
  - `net/minecraft/entity/player/ClientPlayerEntity.java :: tickMovement : L545-L549`
  - `net/minecraft/client/MinecraftClient.java :: tick : L1582-L1595`

- **Critical Hit (`PlayerEntity.java:944-955`):**
  - Alle 7 Bedingungen müssen wahr sein:
    1. `this.fallDistance > 0.0F`
    2. `!this.onGround`
    3. `!this.isClimbing()` (nicht auf Leiter/Ranke)
    4. `!this.isTouchingWater()`
    5. `!this.hasStatusEffect(StatusEffect.BLINDNESS)`
    6. `this.vehicle == null`
    7. `entity instanceof LivingEntity`
  - **Schadensformel:** `if (bl && f > 0.0F) f *= 1.5F;` **danach** `f += g;` (Sharpness/Smite/Bane-Verzauberungsschaden `g` wird in 1.8.9 **nicht** mit `1.5F` multipliziert!).
  - Hinweis: In 1.8.9 verhindert Sprinting **keinen** Crit (im Gegensatz zu 1.9+) – man kann sprintend critten!
- **Block-Hit (`SwordItem` + `PlayerEntity` + `ClientPlayerEntity` + `MinecraftClient`):**
  - Rechtsklick mit Schwert startet `UseAction.BLOCK` mit `maxUseTime = 72000` Ticks (`SwordItem.java:72-85`).
  - **Movement-Slowdown (`ClientPlayerEntity.java:545-549`):** `movementSideways *= 0.2F`, `movementForward *= 0.2F`, `field_1763 = 0` (bricht Sprint in `L580` ab → wirkt zugleich als Sprint-Reset!).
  - **Schadensreduktion (`PlayerEntity.java:832-834`):** Wenn `!source.bypassesArmor() && isBlocking() && damage > 0.0F`:
    $$\text{damage} = (1.0\text{F} + \text{damage}) \cdot 0.5\text{F}$$
  - **Block-Hit-Timing (`MinecraftClient.java:1582-1595`):** Solange `isUsingItem() == true`, werden alle `attackKey.wasPressed()`-Klicks geschluckt (selbst in dem Tick, in dem RMB losgelassen wird!). Für echtes 1.8.9-Block-Hitting erfolgt der Angriff daher immer **vor** oder **1 Tick nach** dem Loslassen von RMB (oder im selben Tick direkt vor `doUse()` in `L1596-L1602`, da `attackKey` vor `useKey` abgearbeitet wird!).

---

## 7. Server-Override-Schnittstelle (BedWars / Practice vs. Vanilla 1.8.9)

Multiplayer-Server (z. B. Hypixel BedWars, Minemen Club, Lunar, Spigot/Paper-KB-Plugins) verändern gezielt einzelne PvP-Parameter, während die Client-Movement- und Bridging-Physik unverändert Vanilla 1.8.9 bleibt. Für den Simulator sollte eine strikt getrennte `CombatOverrideConfig` über den unveränderten Vanilla-Konstanten liegen:

| Parameter | Vanilla 1.8.9 Default | Quelle (Vanilla) | Typische Server-Overrides (BedWars / Practice) |
| --- | --- | --- | --- |
| `knockbackFriction` (Velocity-Halbierung) | `2.0` (`/= 2.0`) | `LivingEntity.java:764-766` | `1.8` – `2.2` (oder getrennt X/Z vs. Y) |
| `knockbackHorizontal` (`h` für X/Z) | `0.4F` | `LivingEntity.java:763, 767, 769` | `0.35` – `0.45` |
| `knockbackVertical` (`h` für Y) | `0.4F` | `LivingEntity.java:763, 768` | `0.35` – `0.42` |
| `knockbackVerticalLimit` (Y-Cap) | `0.4F` | `LivingEntity.java:770-772` | `0.38` – `0.45` |
| `knockbackExtraHorizontal` (Sprint/KB-Stufe) | `0.5F` | `PlayerEntity.java:969` | `0.40` – `0.55` |
| `knockbackExtraVertical` (Sprint/KB-Stufe) | `0.1` (`double`) | `PlayerEntity.java:969` | `0.0` – `0.1` (Practice-Server reduzieren oft Y-Extra) |
| `airHorizontalMultiplier` / `airVerticalMultiplier` | `1.0` (kein separater Luft-Faktor) | `LivingEntity.java:759-774` | `0.85` – `1.0` (Combo-Kontrolle in der Luft) |
| `attackerHitSlowdown` | `0.6` (`double`) | `PlayerEntity.java:970-971` | `0.6` (Vanilla) oder `0.6`–`1.0` (KeepSprint-Varianten) |
| `maxHurtResistantTime` / Hit-Delay-Ticks | `20` (10 Ticks Invuln.) | `LivingEntity.java:75, 635` | `20` (Standard) oder `18`–`20` / Combo-Mode (`2`–`6`) |
| `wTapRequiresServerSprintReset` | `true` (Vanilla-Desync-Mechanik) | `ClientPlayerEntity.java:126-135` | `true` (Standard 1.8.9 Practice/BedWars) |
| `entityReachSurvival` | `3.0` (`double`) | `GameRenderer.java:351, 408` | `3.0` (Client) + Server-Toleranz (`3.0`–`3.1` Anti-Cheat) |
| `missPenaltyTicks` (`attackCooldown`) | `10` (`int`) | `MinecraftClient.java:1174, 1190` | `10` (Vanilla 1.8.9) oder `0` (1.7-Animation/NoHitDelay-Mods) |
