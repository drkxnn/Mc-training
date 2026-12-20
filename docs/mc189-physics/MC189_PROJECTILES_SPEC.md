# Minecraft 1.8.9 Projektil-, Bogen-, Feuerball- & Explosions-Spezifikation (Code-verifiziert)

- **Quellcode-Basis:** `D:\mc code\mc-1.8.9-src`
- **Mapping:** Legacy-Fabric-Yarn (`1.8.9+build.604-v2`)
- **Zugehörige Konstanten-Datei:** [mc189_projectiles_constants.json](file:///D:/full/Downloads/Mc%20training/docs/mc189-physics/mc189_projectiles_constants.json)
- **Basis-Physik-Spezifikation:** [MC189_PHYSICS_SPEC.md](file:///D:/full/Downloads/Mc%20training/docs/mc189-physics/MC189_PHYSICS_SPEC.md)
- **Verifikationsstatus:** Alle Vanilla-Werte, Datentypen (`float` vs. `double` vs. `int`), Bedingungen, Formeln, Code-Ausschnitte und Zeilennummern wurden direkt aus dem lokalen 1.8.9-Quellcode extrahiert und zeilengenau verifiziert. Serverseitige BedWars-/PvP-Plugin-Overrides (Abschnitt 4) sind strikt vom Vanilla-Code getrennt und enthalten keine erfundenen Zahlenwerte.

## MCP ↔ Yarn Klassen- & Methoden-Zuordnung

| MCP-Name (1.8.9) | Yarn-Name (`1.8.9+build.604-v2`) | Relativer Dateipfad |
| --- | --- | --- |
| `IProjectile` | `Projectile` | `net/minecraft/entity/projectile/Projectile.java` |
| `EntityThrowable` | `ThrowableEntity` | `net/minecraft/entity/thrown/ThrowableEntity.java` |
| `EntitySnowball` | `SnowballEntity` | `net/minecraft/entity/thrown/SnowballEntity.java` |
| `EntityEnderPearl` | `EnderPearlEntity` | `net/minecraft/entity/thrown/EnderPearlEntity.java` |
| `ItemSnowball` | `SnowballItem` | `net/minecraft/item/SnowballItem.java` |
| `ItemEnderPearl` | `EnderPearlItem` | `net/minecraft/item/EnderPearlItem.java` |
| `ItemBow` | `BowItem` | `net/minecraft/item/BowItem.java` |
| `EntityArrow` | `AbstractArrowEntity` | `net/minecraft/entity/projectile/AbstractArrowEntity.java` |
| `EntityFireball` | `ExplosiveProjectileEntity` | `net/minecraft/entity/projectile/ExplosiveProjectileEntity.java` |
| `EntityLargeFireball` | `FireballEntity` | `net/minecraft/entity/projectile/FireballEntity.java` |
| `EntitySmallFireball` | `SmallFireballEntity` | `net/minecraft/entity/projectile/SmallFireballEntity.java` |
| `ItemFireball` | `FireChargeItem` | `net/minecraft/item/FireChargeItem.java` |
| `EntityGhast` | `GhastEntity` | `net/minecraft/entity/mob/GhastEntity.java` |
| `Explosion` | `Explosion` | `net/minecraft/world/explosion/Explosion.java` |
| `S27PacketExplosion` | `ExplosionS2CPacket` | `net/minecraft/network/packet/s2c/play/ExplosionS2CPacket.java` |
| `EnchantmentProtection` | `ProtectionEnchantment` | `net/minecraft/enchantment/ProtectionEnchantment.java` |
| `DamageSource` / `EntityDamageSourceIndirect` | `DamageSource` / `ProjectileDamageSource` | `net/minecraft/entity/damage/DamageSource.java`, `ProjectileDamageSource.java` |
| `Entity` / `EntityLivingBase` | `Entity` / `LivingEntity` | `net/minecraft/entity/Entity.java`, `LivingEntity.java` |
| `EntityPlayer` / `EntityPlayerMP` | `PlayerEntity` / `ServerPlayerEntity` | `net/minecraft/entity/player/PlayerEntity.java`, `ServerPlayerEntity.java` |
| `AbstractClientPlayer` / `EntityPlayerSP` | `AbstractClientPlayerEntity` / `ClientPlayerEntity` | `net/minecraft/client/network/AbstractClientPlayerEntity.java`, `net/minecraft/entity/player/ClientPlayerEntity.java` |
| `EntityRenderer` | `GameRenderer` | `net/minecraft/client/render/GameRenderer.java` |
| `NetHandlerPlayServer` / `NetHandlerPlayClient` | `ServerPlayNetworkHandler` / `ClientPlayNetworkHandler` | `net/minecraft/server/network/ServerPlayNetworkHandler.java`, `net/minecraft/client/network/ClientPlayNetworkHandler.java` |
| `World` / `WorldServer` | `World` / `ServerWorld` | `net/minecraft/world/World.java`, `net/minecraft/server/world/ServerWorld.java` |

**Wichtige unbenannte / abweichende Yarn-Methoden- & Feldnamen:**
- `ThrowableEntity.method_3234()` → Basis-Wurfgeschwindigkeit (`1.5F`, MCP `getVelocity`)
- `ThrowableEntity.method_3235()` → Pitch-Offset beim Werfen (`0.0F`, MCP `getInaccuracy` / `func_70183_g`)
- `ThrowableEntity.field_4079` → Ticks in der Luft (MCP `ticksInAir`)
- `ThrowableEntity.field_6932` → Werfer-Referenz (MCP `thrower`)
- `AbstractArrowEntity.field_4022` → Ticks in der Luft (MCP `ticksInAir`)
- `ExplosiveProjectileEntity.target` → Schütze / Owner (`LivingEntity`, MCP `shootingEntity`)
- `ExplosiveProjectileEntity.field_4041` → Ticks in der Luft (MCP `ticksInAir`)
- `PlayerEntity.getRemainingUseTime()` → **Achtung Benennung!** Gibt tatsächlich die **verstrichenen** Benutzungs-Ticks zurück (`useItem.getMaxUseTime() - itemUseTicks`, MCP `getItemInUseDuration`)!
- `Box.method_585(Vec3d, Vec3d)` → Ray-AABB-Schnitt (MCP `calculateIntercept`)
- `LivingEntity.method_6109(Entity, float, double, double)` → Standard-Knockback (MCP `knockBack`)
- `World.method_3612(Vec3d, Box)` → Explosions-Sichtbarkeits-/Exposure-Faktor (MCP `getBlockDensity`)
- `ProtectionEnchantment.method_4658(Entity, double)` → Blast-Protection-Knockback-Reduktion (MCP `func_92092_a`)

---

## 1. Wurf-Projektile: `ThrowableEntity`, Schneeball & Enderperle

### 1.1 Spawn-Position, Startvektor, Streuung & Spieler-Bewegung
- **Fundstellen:**
  - `net/minecraft/entity/thrown/ThrowableEntity.java :: ThrowableEntity.<init> : L57-L71`
  - `net/minecraft/entity/thrown/ThrowableEntity.java :: ThrowableEntity.method_3234 : L80-L82`
  - `net/minecraft/entity/thrown/ThrowableEntity.java :: ThrowableEntity.method_3235 : L84-L86`
  - `net/minecraft/entity/thrown/ThrowableEntity.java :: ThrowableEntity.setVelocity : L89-L107`
  - `net/minecraft/item/SnowballItem.java :: SnowballItem.<init>, onStartUse : L11-L29`
  - `net/minecraft/item/EnderPearlItem.java :: EnderPearlItem.<init>, onStartUse : L11-L30`
  - `net/minecraft/util/math/MathHelper.java :: MathHelper.sqrt(double) : L28-L30`, `MathHelper.atan2 : L295`

```java
// ThrowableEntity.java : L57-L71
public ThrowableEntity(World world, LivingEntity livingEntity) {
    super(world);
    this.field_6932 = livingEntity;
    this.setBounds(0.25F, 0.25F);
    this.refreshPositionAndAngles(
        livingEntity.x,
        livingEntity.y + livingEntity.getEyeHeight(),
        livingEntity.z,
        livingEntity.yaw,
        livingEntity.pitch
    );
    this.x = this.x - MathHelper.cos(this.yaw / 180.0F * (float) Math.PI) * 0.16F;
    this.y -= 0.1F;
    this.z = this.z - MathHelper.sin(this.yaw / 180.0F * (float) Math.PI) * 0.16F;
    this.updatePosition(this.x, this.y, this.z);
    float f = 0.4F;
    this.velocityX = -MathHelper.sin(this.yaw / 180.0F * (float) Math.PI)
        * MathHelper.cos(this.pitch / 180.0F * (float) Math.PI) * f;
    this.velocityZ = MathHelper.cos(this.yaw / 180.0F * (float) Math.PI)
        * MathHelper.cos(this.pitch / 180.0F * (float) Math.PI) * f;
    this.velocityY = -MathHelper.sin((this.pitch + this.method_3235()) / 180.0F * (float) Math.PI) * f;
    this.setVelocity(this.velocityX, this.velocityY, this.velocityZ, this.method_3234(), 1.0F);
}

// ThrowableEntity.java : L80-L107
protected float method_3234() { return 1.5F; }
protected float method_3235() { return 0.0F; }

@Override
public void setVelocity(double x, double y, double z, float speed, float divergence) {
    float f = MathHelper.sqrt(x * x + y * y + z * z);
    x /= f;
    y /= f;
    z /= f;
    x += this.random.nextGaussian() * 0.0075F * divergence;
    y += this.random.nextGaussian() * 0.0075F * divergence;
    z += this.random.nextGaussian() * 0.0075F * divergence;
    x *= speed;
    y *= speed;
    z *= speed;
    this.velocityX = x;
    this.velocityY = y;
    this.velocityZ = z;
    float g = MathHelper.sqrt(x * x + z * z);
    this.prevYaw = this.yaw = (float)(MathHelper.atan2(x, z) * 180.0 / (float) Math.PI);
    this.prevPitch = this.pitch = (float)(MathHelper.atan2(y, g) * 180.0 / (float) Math.PI);
    this.inGroundTime = 0;
}
```

- **Exakte Spawn-Position (`double` Position, `float` Offsets):**
  - Ausgangspunkt (`L61`): `(livingEntity.x, livingEntity.y + livingEntity.getEyeHeight(), livingEntity.z)` mit `eyeHeight = 1.62F` stehend bzw. `1.54F` sneakend (`PlayerEntity.java:1628-1639`, siehe `MC189_PHYSICS_SPEC.md` §2.2).
  - Seitlicher Versatz nach rechts in Blickrichtung (`L62-L64`):
    - `x -= Math.fround(MathHelper.cos(Math.fround(yaw / 180.0F * PI_F)) * 0.16F)`
    - `y -= Math.fround(0.1)` (`0.1F` als 32-Bit-`float` auf `double` verbreitert: `0.10000000149011612`)
    - `z -= Math.fround(MathHelper.sin(Math.fround(yaw / 180.0F * PI_F)) * 0.16F)`
  - Anschließend `updatePosition(this.x, this.y, this.z)` (`L65`, `Entity.java:230-237`), wodurch die AABB `[x - 0.125F, y, z - 0.125F]` bis `[x + 0.125F, y + 0.25F, z + 0.125F]` erzeugt wird.
- **Startvektor & Streuung:**
  - `f = 0.4F` (`float`, `L66`) skaliert den initialen Richtungsvektor in `float`-Arithmetik (`L67-L69`), bevor `setVelocity` den Vektor mit `float len = MathHelper.sqrt(x*x + y*y + z*z)` (`L90`, `MathHelper.sqrt(double)` gibt 32-Bit-`float` zurück!) wieder auf Länge 1 normalisiert (`L91-L93`).
  - Pitch-Offset `method_3235() = 0.0F` (`float`, `L85`); weder `SnowballEntity` noch `EnderPearlEntity` überschreiben `method_3235()` oder `method_3234()`.
  - Basis-Geschwindigkeit `speed = method_3234() = 1.5F` (`float`, `L81`, entspricht `30.0` Blöcke/s).
  - Zufällige Streuung (`L70, L94-L99`): `divergence = 1.0F` (`float`), Gauß-Faktor `0.0075F` (`float`). Pro Achse in `double`:
    $$v_i = \left(\frac{d_i}{\text{fround}(\|\vec{d}\|)} + \mathcal{N}(0, 1) \cdot \text{double}(0.0075\text{F}) \cdot \text{double}(1.0\text{F})\right) \cdot \text{double}(1.5\text{F})$$
    (Standardabweichung pro Achse nach Skalierung: $0.0075 \cdot 1.5 = 0.01125$ Blöcke/Tick).
- **Wird die eigene Spieler-Bewegung addiert?**
  - **NEIN!** In Minecraft 1.8.9 addiert `ThrowableEntity` die Werfer-Velocity (`livingEntity.velocityX/Y/Z`) **nicht** (`ThrowableEntity.java:57-71`). Die Addition der Werfer-Bewegung wurde erst ab 1.9 eingeführt.
- **Item-Verhalten & Cooldown in Vanilla 1.8.9:**
  - `SnowballItem` (`L11-L29`): `maxCount = 16` (`L12`), **kein Vanilla-Cooldown** (bei gehaltenem Rechtsklick greift nur `MinecraftClient.blockPlaceDelay = 4` Ticks; einzelne Klicks umgehen den Delay, siehe `MC189_PHYSICS_SPEC.md` §1.2).
  - `EnderPearlItem` (`L11-L30`): `maxCount = 16` (`L12`), **kein Vanilla-Cooldown**, aber im Creative-Modus explizit blockiert (`if (player.abilities.creativeMode) return stack;`, `L18-L20`).

### 1.2 Hitbox & Exakte Tick-Reihenfolge (`ThrowableEntity.tick`)
- **Fundstellen:**
  - `net/minecraft/entity/thrown/ThrowableEntity.java :: ThrowableEntity.<init> : L38, L60, L76`
  - `net/minecraft/entity/thrown/ThrowableEntity.java :: ThrowableEntity.tick : L123-L246`
  - `net/minecraft/entity/thrown/ThrowableEntity.java :: ThrowableEntity.getGravity : L248-L250`
  - `net/minecraft/entity/thrown/EnderPearlEntity.java :: EnderPearlEntity.tick : L78-L85`
  - `net/minecraft/world/World.java :: World.rayTrace : L610-L612, L618-L635`

- **Hitbox:** `width = 0.25F` (`float`), `height = 0.25F` (`float`), halbe Breite `0.125F` (`L38, L60, L76`).
- **Exakte Ausführungsreihenfolge pro Tick:**
  0. **Nur `EnderPearlEntity.tick()` (`EnderPearlEntity.java:78-85`):** Prüft `owner instanceof PlayerEntity && !owner.isAlive()`. Falls der Werfer tot ist, wird die Enderperle sofort entfernt (`this.remove()`) und `super.tick()` nicht mehr ausgeführt.
  1. **Tick-Start (`ThrowableEntity.java:124-130`):** Speichert `prevTickX/Y/Z = x/y/z`, ruft `super.tick()` auf, dekrementiert `shake` falls `> 0`.
  2. **`inGround`-Prüfung (`L132-L150`):** Falls `inGround`: existiert der gespeicherte Block noch, wird `inGroundTime++` gezählt und bei `inGroundTime == 1200` (60 s, `L135`) entfernt (`return`). Andernfalls löst sich das Projektil (`inGround = false`, `velocity *= random.nextFloat() * 0.2F`, Reset der Timer). Ist `!inGround`, wird `field_4079++` (Ticks in der Luft, `L149`) erhöht.
  3. **Block-Raycast (`L152-L159`):**
     ```java
     Vec3d vec3d = new Vec3d(this.x, this.y, this.z);
     Vec3d vec3d2 = new Vec3d(this.x + this.velocityX, this.y + this.velocityY, this.z + this.velocityZ);
     BlockHitResult blockHitResult = this.world.rayTrace(vec3d, vec3d2);
     ```
     - `world.rayTrace(vec3d, vec3d2)` ruft `rayTrace(start, end, false, false, false)` auf (`World.java:610-612`): Flüssigkeiten werden ignoriert (`bl = false`), **Blöcke ohne Kollisionsbox werden NICHT ignoriert (`bl2 = false`)**, solange `block.canCollide(state, false)` wahr ist (z. B. hohes Gras, Blumen, Fackeln können ein `ThrowableEntity` auslösen!).
     - Bei einem Blocktreffer wird `vec3d2` auf `blockHitResult.pos` verkürzt (`L157-L159`), sodass Entities hinter dem getroffenen Block nicht getroffen werden.
  4. **Entity-Kollisions-Raycast (`L161-L186`, NUR serverseitig `if (!this.world.isClient)`):**
     - Kandidatensuche über `this.world.getEntitiesIn(this, this.getBoundingBox().stretch(velocityX, velocityY, velocityZ).expand(1.0, 1.0, 1.0))` (`L163`).
     - Filter pro Kandidat `entity2`: `entity2.collides() && (entity2 != livingEntity || this.field_4079 >= 5)` (`L169`) — der eigene Werfer wird in den ersten 4 Luft-Ticks ignoriert, ab Tick 5 (`field_4079 >= 5`) kann er getroffen werden.
     - **Hitbox-Expansion:** `float f = 0.3F;` → `Box box = entity2.getBoundingBox().expand(0.3F, 0.3F, 0.3F);` (`L170-L171`, Spieler-Zielbox damit effektiv `1.2 × 2.4 × 1.2`).
     - Schnittpunkt über `box.method_585(vec3d, vec3d2)` (`L172`); gewählt wird der **nächste** Treffer zu `vec3d` via `squaredDistanceTo` (`e < d || d == 0.0`, `L174-L178`).
  5. **Kollisions-Auswertung (`L188-L194`) — VOR Positions-Update!:**
     - Falls `blockHitResult != null`: Bei `Blocks.NETHER_PORTAL` wird `setInNetherPortal(...)` aufgerufen, sonst **`this.onCollision(blockHitResult)`** (`L192`).
     - **Kritisch:** `onCollision` läuft noch bei den **alten** Koordinaten `(this.x, this.y, this.z)` vom Tick-Beginn!
  6. **Positions-Update (`L196-L198`):**
     ```java
     this.x = this.x + this.velocityX;
     this.y = this.y + this.velocityY;
     this.z = this.z + this.velocityZ;
     ```
  7. **Rotation / Pitch- & Yaw-Update (`L199-L220`):**
     - `g = MathHelper.sqrt(velocityX * velocityX + velocityZ * velocityZ)` (`float`, `L199`)
     - `yaw = (float)(MathHelper.atan2(velocityX, velocityZ) * 180.0 / (float)Math.PI)` (`L200`)
     - `pitch = (float)(MathHelper.atan2(velocityY, g) * 180.0 / (float)Math.PI)` (`L201`)
     - Winkel-Unwrapping von `prevPitch` / `prevYaw` in `±360.0F`-Schritten (`L203-L217`), danach Glättung (`L219-L220`): `pitch = prevPitch + (pitch - prevPitch) * 0.2F`, `yaw = prevYaw + (yaw - prevYaw) * 0.2F`.
  8. **Drag & Gravitation (`L221-L245`) — EXAKTE REIHENFOLGE:**
     ```java
     float h = 0.99F;
     float j = this.getGravity(); // 0.03F (L248-L250)
     if (this.isTouchingWater()) {
         // 4 BUBBLE-Partikel bei pos - velocity * 0.25F (L224-L236)
         h = 0.8F; // L238
     }
     this.velocityX *= h; // L241
     this.velocityY *= h; // L242
     this.velocityZ *= h; // L243
     this.velocityY -= j; // L244
     this.updatePosition(this.x, this.y, this.z); // L245
     ```
     - **Erst Drag, dann Gravitation!** Luft-Drag `0.99F` (`float`), Wasser-Drag `0.8F` (`float`), Gravitation `0.03F` (`float`), abschließend AABB-Update über `updatePosition`.

### 1.3 Schneeball-Treffer (`SnowballEntity.onCollision`)
- **Fundstellen:**
  - `net/minecraft/entity/thrown/SnowballEntity.java :: SnowballEntity.onCollision : L24-L41`
  - `net/minecraft/entity/damage/DamageSource.java :: DamageSource.thrownProjectile : L62-L64`
  - `net/minecraft/entity/player/PlayerEntity.java :: PlayerEntity.damage : L755-L795`
  - `net/minecraft/entity/LivingEntity.java :: LivingEntity.damage : L616-L705`, `method_6109 : L759-L774`

```java
// SnowballEntity.java : L24-L41
@Override
protected void onCollision(BlockHitResult result) {
    if (result.entity != null) {
        int i = 0;
        if (result.entity instanceof BlazeEntity) {
            i = 3;
        }
        result.entity.damage(DamageSource.thrownProjectile(this, this.getOwner()), i);
    }
    for (int i = 0; i < 8; i++) {
        this.world.addParticle(ParticleType.SNOWBALL, this.x, this.y, this.z, 0.0, 0.0, 0.0);
    }
    if (!this.world.isClient) {
        this.remove();
    }
}

// PlayerEntity.java : L783-L792
if (amount == 0.0F) {
    return false;
} else {
    ...
    return super.damage(source, amount);
}
```

- **Schaden:**
  - Gegen `BlazeEntity`: `3` (`int`, als `3.0F` an `damage(DamageSource, float)` übergeben, `L27-L31`).
  - Gegen **Spieler und alle anderen Entities**: `0` (`0.0F`, `L26, L31`).
- **DamageSource:** `DamageSource.thrownProjectile(this, this.getOwner())` erzeugt `new ProjectileDamageSource("thrown", this, owner).setProjectile()` (`DamageSource.java:62-64`), mit `getSource() == snowball` und `getAttacker() == owner` (`ProjectileDamageSource.java:18-26`).
- **Knockback-Verhalten in Vanilla 1.8.9 (WICHTIGE ABGRENZUNG):**
  - **Gegen Spieler (`PlayerEntity` / `ServerPlayerEntity`):** `PlayerEntity.damage` bricht bei **`if (amount == 0.0F) { return false; }`** (`PlayerEntity.java:783-785`) ab, **bevor** `LivingEntity.damage` erreicht wird! Ein Vanilla-1.8.9-Schneeball verursacht gegen Spieler daher **0 Schaden, KEINEN Knockback, KEINE Hurt-Animation und KEINEN `timeUntilRegen`-Reset**!
  - **Gegen Nicht-Spieler-Mobs (`LivingEntity`, nicht `PlayerEntity`):** `LivingEntity.damage` besitzt **keinen** `amount == 0.0F`-Abbruch! Ist der Mob nicht in i-Frames (`timeUntilRegen <= defaultMaxHealth / 2.0F`), setzt `LivingEntity.damage` (`L644-L686`) `timeUntilRegen = 20`, `hurtTime = maxHurtTime = 10`, sendet Entity-Status `2` und ruft wegen `source.getAttacker() != null` `this.method_6109(owner, 0.0F, d, e)` auf → **voller Standard-Vanilla-Knockback (`0.4F`)** entlang `(owner.x - target.x, owner.z - target.z)`!
  - *(Hinweis: PvP-Server wie Hypixel/Spigot patchen `PlayerEntity.damage`, damit Schneebälle auch Spieler zurückstoßen — siehe Abschnitt 4.)*

### 1.4 Enderperlen-Treffer (`EnderPearlEntity.onCollision`)
- **Fundstellen:**
  - `net/minecraft/entity/thrown/EnderPearlEntity.java :: EnderPearlEntity.onCollision : L32-L75`
  - `net/minecraft/entity/player/ServerPlayerEntity.java :: ServerPlayerEntity.refreshPositionAfterTeleport : L785-L787`
  - `net/minecraft/server/network/ServerPlayNetworkHandler.java :: ServerPlayNetworkHandler.requestTeleport, teleportRequest : L362-L395`
  - `net/minecraft/client/network/ClientPlayNetworkHandler.java :: ClientPlayNetworkHandler.onPlayerPositionLook : L514-L558`
  - `net/minecraft/entity/damage/DamageSource.java :: DamageSource.FALL : L21, L118-L120`
  - `net/minecraft/entity/LivingEntity.java :: LivingEntity.damage : L634-L690`

```java
// EnderPearlEntity.java : L32-L75
@Override
protected void onCollision(BlockHitResult result) {
    LivingEntity livingEntity = this.getOwner();
    if (result.entity != null) {
        if (result.entity == this.owner) {
            return;
        }
        result.entity.damage(DamageSource.thrownProjectile(this, livingEntity), 0.0F);
    }
    // 32 NETHER_PORTAL-Partikel (L42-L47) ...
    if (!this.world.isClient) {
        if (livingEntity instanceof ServerPlayerEntity) {
            ServerPlayerEntity serverPlayerEntity = (ServerPlayerEntity)livingEntity;
            if (serverPlayerEntity.networkHandler.getConnection().isOpen()
                && serverPlayerEntity.world == this.world
                && !serverPlayerEntity.isSleeping()) {
                if (this.random.nextFloat() < 0.05F && this.world.getGameRules().getBoolean("doMobSpawning")) {
                    EndermiteEntity endermiteEntity = new EndermiteEntity(this.world);
                    endermiteEntity.setPlayerSpawned(true);
                    endermiteEntity.refreshPositionAndAngles(livingEntity.x, livingEntity.y, livingEntity.z, livingEntity.yaw, livingEntity.pitch);
                    this.world.spawnEntity(endermiteEntity);
                }
                if (livingEntity.hasVehicle()) {
                    livingEntity.startRiding(null);
                }
                livingEntity.refreshPositionAfterTeleport(this.x, this.y, this.z);
                livingEntity.fallDistance = 0.0F;
                livingEntity.damage(DamageSource.FALL, 5.0F);
            }
        } else if (livingEntity != null) {
            livingEntity.refreshPositionAfterTeleport(this.x, this.y, this.z);
            livingEntity.fallDistance = 0.0F;
        }
        this.remove();
    }
}
```

- **Eigen-Treffer-Schutz:** Trifft die Perle `this.owner` (`L35-L37`), bricht `onCollision` per `return;` ab — die Perle zerbricht nicht und fliegt weiter. Trifft sie eine andere Entity, ruft sie `damage(thrownProjectile, 0.0F)` (`L39`) auf (gleiches 0-Schaden-Verhalten wie Schneeball).
- **Exakte Teleport-Zielposition:**
  - `livingEntity.refreshPositionAfterTeleport(this.x, this.y, this.z)` (`L64`).
  - Da `onCollision` in `ThrowableEntity.tick()` (`L192`) **vor** `this.x += this.velocityX` (`L196-L198`) aufgerufen wird, ist das Teleport-Ziel **die Perlenposition zu Beginn des Einschlag-Ticks** — **nicht** `blockHitResult.pos`!
- **Zurückgesetzte Entity-Felder beim Teleport:**
  1. `livingEntity.fallDistance = 0.0F;` (`float`, `L65`).
  2. Falls `livingEntity.hasVehicle()`: steigt aus (`startRiding(null)`, `L60-L62`).
  3. **Position & Velocity:**
     - **Serverseitig:** `ServerPlayerEntity.refreshPositionAfterTeleport` (`L785-L787`) → `ServerPlayNetworkHandler.requestTeleport(x, y, z, yaw, pitch)` (`L362-L364`) → `teleportRequest(..., Collections.emptySet())` (`L366-L395`) ruft `player.updatePositionAndAngles(x, y, z, yaw, pitch)` auf (setzt `prevX/Y/Z`, `x/y/z`, `prevYaw/yaw`, `prevPitch/pitch`, AABB — setzt serverseitig `velocityX/Y/Z` selbst nicht auf `0`) und sendet ein `PlayerPositionLookS2CPacket` mit **leerer Flag-Menge** (alle Koordinaten absolut).
     - **Clientseitig (`ClientPlayNetworkHandler.onPlayerPositionLook`, `L523-L541`):** Weil `Flag.X`, `Flag.Y`, `Flag.Z` **nicht** gesetzt sind, setzt der Client explizit:
       ```java
       playerEntity.velocityX = 0.0;
       playerEntity.velocityY = 0.0;
       playerEntity.velocityZ = 0.0;
       ```
       und antwortet mit `PlayerMoveC2SPacket.Both(x, minY, z, yaw, pitch, false)` (`onGround = false`). Im Ergebnis wird die Spieler-Velocity beim Perlen-Teleport also effektiv auf `(0.0, 0.0, 0.0)` zurückgesetzt!
     - Für Nicht-Spieler (`else if (livingEntity != null)`, `L68-L71`) ruft `Entity.refreshPositionAfterTeleport` nur `refreshPositionAndAngles` auf (kein Velocity-Reset, kein Eigenschaden).
- **Endermite-Spawn:** Mit Wahrscheinlichkeit `0.05F` (5 %) bei `doMobSpawning == true` an der **alten** Spielerposition vor dem Teleport (`L53-L58`).
- **Eigenschaden, `hurtResistantTime` & Knockback:**
  - `livingEntity.damage(DamageSource.FALL, 5.0F);` (`L66`, `5.0F` = 2,5 Herzen).
  - `DamageSource.FALL` besitzt `bypassesArmor = true`, `exhaustion = 0.0F` und `getAttacker() == null` (`DamageSource.java:21, 118-120`). Rüstung reduziert den Schaden nicht, aber Protection-/Feather-Falling-Verzauberungen (`applyEnchantmentsToDamage`) und Absorption wirken; im Creative-Modus blockiert `abilities.invulnerable`.
  - **`hurtResistantTime` (`timeUntilRegen`):** Falls der Spieler sich nicht bereits in i-Frames befindet (`timeUntilRegen <= 10.0F`), setzt `LivingEntity.damage` (`L644-L647`) `timeUntilRegen = defaultMaxHealth` (`20` Ticks → 10 Ticks Unverwundbarkeitsfenster), `field_6778 = 5.0F` und `hurtTime = maxHurtTime = 10`. Befindet er sich bereits in i-Frames, wird nur die Differenz `5.0F - field_6778` (falls `> 0`) ohne Reset von `timeUntilRegen` abgezogen (`L635-L642`).
  - **Knockback:** Weil `DamageSource.FALL.getAttacker() == null`, wird der Zweig `if (entity != null)` in `LivingEntity.damage` (`L675-L686`) **nicht** betreten → **`method_6109` wird NICHT aufgerufen, es entsteht KEIN Knockback-Impuls!** Es wird lediglich `knockbackVelocity = (int)(Math.random() * 2.0) * 180` (Kamera-Hurt-Tilt) und `scheduleVelocityUpdate()` gesetzt (`L671-L689`).

---

## 2. Bogen & Pfeil

### 2.1 Bogen-Ladekurve (`BowItem`)
- **Fundstellen:**
  - `net/minecraft/item/BowItem.java :: BowItem.onUseStopped : L23-L69`, `getMaxUseTime : L77-L79`, `onStartUse : L87-L93`
  - `net/minecraft/entity/player/PlayerEntity.java :: PlayerEntity.setUseItem : L1477-L1485`, `tick : L194-L208`, `stopUsingItem : L167-L173`

```java
// BowItem.java : L26-L40, L77-L79
int i = this.getMaxUseTime(stack) - remainingTicks;
float f = i / 20.0F;
f = (f * f + f * 2.0F) / 3.0F;
if (f < 0.1) {
    return;
}
if (f > 1.0F) {
    f = 1.0F;
}
AbstractArrowEntity abstractArrowEntity = new AbstractArrowEntity(world, player, f * 2.0F);
if (f == 1.0F) {
    abstractArrowEntity.setCritical(true);
}
...
public int getMaxUseTime(ItemStack stack) {
    return 72000;
}
```

- **Exakte Parameter & Berechnung:**
  - `maxUseTime = 72000` (`int`, `L78`, entspricht 1 Stunde bei 20 TPS). Beim Start (`onStartUse`, `L87-L93`) ruft der Bogen `player.setUseItem(stack, 72000)` auf (nur im Creative oder bei vorhandenem `Items.ARROW` im Inventar). Pro Spieler-Tick wird `this.itemUseTicks` dekrementiert (`--this.itemUseTicks`, `PlayerEntity.java:201`).
  - Genutzte Ticks beim Loslassen (`stopUsingItem`, `PlayerEntity.java:169`):
    $$i = 72000 - \text{remainingTicks} \quad (\text{int}, \text{ L26})$$
  - Lineare Zeit-Normierung (`float`, `L27`):
    $$t = \text{fround}\!\left(\frac{i}{20.0\text{F}}\right)$$
  - **Nichtlineare Ladeformel (`float`, `L28`):**
    $$f = \text{fround}\!\left(\frac{\text{fround}(t \cdot t) + \text{fround}(t \cdot 2.0\text{F})}{3.0\text{F}}\right)$$
  - **Mindest-Ladewert zum Abfeuern:** `if (f < 0.1) return;` (`L29-L31`; `0.1` ist ein `double`-Literal!).
    - Tick-Check: $i = 0 \Rightarrow f = 0.0\text{F}$; $i = 1 \Rightarrow f \approx 0.03417\text{F}$; $i = 2 \Rightarrow f = 0.07\text{F} < 0.1$; **$i = 3 \Rightarrow f = 0.1075\text{F} \ge 0.1$** → Abfeuern frühestens nach **3 Ticks** (150 ms)!
  - **Obergrenze & Critical-Flag:**
    - `if (f > 1.0F) f = 1.0F;` (`L33-L35`). Da $f(20) = (1.0\text{F} + 2.0\text{F}) / 3.0\text{F} = 1.0\text{F}$, ist die volle Spannung exakt ab **`i >= 20` Ticks** (1,0 s) erreicht.
    - **`critical = true`** genau dann, wenn **`f == 1.0F`** (`L38-L40`, also ab 20 Ticks Spannung).

### 2.2 Spieler-Effekte beim Bogenspannen: Slowdown & FOV-Zoom
- **Movement-Slowdown (Referenz auf `MC189_PHYSICS_SPEC.md` §3.1):**
  - **Fundstelle:** `net/minecraft/entity/player/ClientPlayerEntity.java :: ClientPlayerEntity.tickMovement : L545-L582`
  - Solange `this.isUsingItem() && !this.hasVehicle()` aktiv ist, werden `input.movementSideways` und `input.movementForward` mit **`0.2F`** (`float`) multipliziert und der Sprint-Double-Tap-Timer `field_1763` auf `0` gesetzt (`L545-L549`).
  - Da `movementForward <= 0.2F < 0.8F` (Sprint-Schwelle) fällt, wird ein aktiver Sprint sofort beendet (`L580-L582`), und ein Sprint-Start ist zusätzlich explizit durch `!this.isUsingItem()` (`L562, L574`) gesperrt.
- **FOV-Zoom-Formel & Übergangsglättung (siehe auch `MC189_PHYSICS_SPEC.md` §2.4):**
  - **Fundstellen:**
    - `net/minecraft/entity/player/PlayerEntity.java :: PlayerEntity.getRemainingUseTime : L163-L165`
    - `net/minecraft/client/network/AbstractClientPlayerEntity.java :: AbstractClientPlayerEntity.getSpeed : L87-L112`
    - `net/minecraft/client/render/GameRenderer.java :: GameRenderer.updateMovementFovMultiplier : L425-L441`, `getFov : L443-L466`

```java
// PlayerEntity.java : L163-L165
public int getRemainingUseTime() {
    return this.isUsingItem() ? this.useItem.getMaxUseTime() - this.itemUseTicks : 0;
}

// AbstractClientPlayerEntity.java : L99-L109
if (this.isUsingItem() && this.getUsedItem().getItem() == Items.BOW) {
    int i = this.getRemainingUseTime(); // verstrichene Lade-Ticks!
    float g = i / 20.0F;
    if (g > 1.0F) {
        g = 1.0F;
    } else {
        g *= g;
    }
    f *= 1.0F - g * 0.15F;
}

// GameRenderer.java : L432-L440 (einmal pro Tick in GameRenderer.tick() : L278)
this.lastMovementFovMultiplier = this.movementFovMultiplier;
this.movementFovMultiplier = this.movementFovMultiplier + (f - this.movementFovMultiplier) * 0.5F;
if (this.movementFovMultiplier > 1.5F) { this.movementFovMultiplier = 1.5F; }
if (this.movementFovMultiplier < 0.1F) { this.movementFovMultiplier = 0.1F; }

// GameRenderer.java : L449-L452 (pro Render-Frame)
f = this.client.options.fov;
f *= this.lastMovementFovMultiplier + (this.movementFovMultiplier - this.lastMovementFovMultiplier) * tickDelta;
```

- **Exakte FOV-Zoom-Kurve (`float`):**
  - `i` = verstrichene Lade-Ticks (`0, 1, ..., 20, ...`, `L100`).
  - $g = \text{fround}(i / 20.0\text{F})$ (`L101`); falls $g > 1.0\text{F}$ → Cap $g = 1.0\text{F}$, sonst quadratisch $g = \text{fround}(g \cdot g)$ (`L102-L106`).
  - Multiplikator auf den Basis-Speed-FOV-Faktor `f` (`L108`): `f *= 1.0F - g * 0.15F` → maximale Zoom-Verkleinerung **`-15 %`** (Faktor **`0.85F`** ab 20 Ticks Spannung).
  - Pro Tick exponentielle Glättung mit Faktor **`0.5F`** (`L433`), geclampt auf **`[0.1F, 1.5F]`** (`L434-L440`); im Render-Frame lineare Interpolation über `tickDelta` zwischen `lastMovementFovMultiplier` und `movementFovMultiplier` (`L451`).

### 2.3 Pfeil-Spawn, Hitbox & Exakte Tick-Flugphysik (`AbstractArrowEntity`)
- **Fundstellen:**
  - `net/minecraft/entity/projectile/AbstractArrowEntity.java :: AbstractArrowEntity.<init> : L44-L48, L50-L55, L81-L99`
  - `net/minecraft/entity/projectile/AbstractArrowEntity.java :: AbstractArrowEntity.setVelocity : L107-L125`
  - `net/minecraft/entity/projectile/AbstractArrowEntity.java :: AbstractArrowEntity.tick : L151-L386`
  - `net/minecraft/item/BowItem.java :: BowItem.onUseStopped : L37`

```java
// AbstractArrowEntity.java : L81-L99 (f = bowCharge * 2.0F aus BowItem.java : L37)
public AbstractArrowEntity(World world, LivingEntity livingEntity, float f) {
    super(world);
    this.renderDistanceMultiplier = 10.0;
    this.owner = livingEntity;
    if (livingEntity instanceof PlayerEntity) {
        this.pickup = 1;
    }
    this.setBounds(0.5F, 0.5F);
    this.refreshPositionAndAngles(
        livingEntity.x,
        livingEntity.y + livingEntity.getEyeHeight(),
        livingEntity.z,
        livingEntity.yaw,
        livingEntity.pitch
    );
    this.x = this.x - MathHelper.cos(this.yaw / 180.0F * (float) Math.PI) * 0.16F;
    this.y -= 0.1F;
    this.z = this.z - MathHelper.sin(this.yaw / 180.0F * (float) Math.PI) * 0.16F;
    this.updatePosition(this.x, this.y, this.z);
    this.velocityX = -MathHelper.sin(this.yaw / 180.0F * (float) Math.PI) * MathHelper.cos(this.pitch / 180.0F * (float) Math.PI);
    this.velocityZ = MathHelper.cos(this.yaw / 180.0F * (float) Math.PI) * MathHelper.cos(this.pitch / 180.0F * (float) Math.PI);
    this.velocityY = -MathHelper.sin(this.pitch / 180.0F * (float) Math.PI);
    this.setVelocity(this.velocityX, this.velocityY, this.velocityZ, f * 1.5F, 1.0F);
}

// AbstractArrowEntity.java : L107-L125
public void setVelocity(double x, double y, double z, float speed, float divergence) {
    float f = MathHelper.sqrt(x * x + y * y + z * z);
    x /= f; y /= f; z /= f;
    x += this.random.nextGaussian() * (this.random.nextBoolean() ? -1 : 1) * 0.0075F * divergence;
    y += this.random.nextGaussian() * (this.random.nextBoolean() ? -1 : 1) * 0.0075F * divergence;
    z += this.random.nextGaussian() * (this.random.nextBoolean() ? -1 : 1) * 0.0075F * divergence;
    x *= speed; y *= speed; z *= speed;
    ...
}
```

- **Hitbox:** `width = 0.5F` (`float`), `height = 0.5F` (`float`), halbe Breite `0.25F` (`L47, L53, L89`).
- **Spawn-Position:** Identisch zu `ThrowableEntity`: Augenhöhe minus `0.1F` Y, seitlich `-0.16F * cos(yawRad)` auf X und `-0.16F * sin(yawRad)` auf Z (`L90-L94`). **Keine Addition der Spieler-Velocity!**
- **Startgeschwindigkeit aus der Ladekurve:**
  - `BowItem` übergibt `f_arg = charge * 2.0F` (`float`, `BowItem.java:37`).
  - Der Konstruktor übergibt `speed = f_arg * 1.5F` (`float`, `AbstractArrowEntity.java:98`).
  - Effektiver Startgeschwindigkeits-Multiplikator:
    $$v_0 = \text{fround}(\text{fround}(\text{charge} \cdot 2.0\text{F}) \cdot 1.5\text{F}) = \text{charge} \cdot 3.0\text{F} \text{ Blöcke/Tick}$$
    - Bei Vollspannung (`charge = 1.0F`): **`3.0F` Blöcke/Tick** (`60.0` Blöcke/s).
    - Bei Mindestspannung (`i = 3`, `charge = 0.1075F`): **`0.3225F` Blöcke/Tick** (`6.45` Blöcke/s).
- **Streuung (`divergence`):** `1.0F` (`float`, `L98`), Gauß-Faktor `0.0075F` (`float`, `L112-L114`) multipliziert mit zufälligem Vorzeichen `(nextBoolean() ? -1 : 1)` (symmetrisch identische Verteilung zu `ThrowableEntity`, verbraucht aber ein zusätzliches `nextBoolean()`).
- **Exakte Tick-Reihenfolge (`AbstractArrowEntity.tick`, `L151-L386`):**
  1. `super.tick()` (`L152`) + ggf. Initialisierung von `yaw`/`pitch` aus Velocity falls `prevPitch == 0.0F && prevYaw == 0.0F` (`L153-L157`).
  2. Block-Prüfung an `(blockX, blockY, blockZ)`: liegt die Pfeilposition innerhalb der Kollisionsbox dieses Blocks, wird `inGround = true` gesetzt (`L159-L168`).
  3. `if (this.shake > 0) this.shake--;` (`L170-L172`).
  4. **Falls `inGround` (`L175-L189`):** Bei unverändertem Block + BlockData wird `life++` gezählt und bei `life >= 1200` (60 s, `L179`) entfernt; sonst gelöst (`inGround = false`, `velocity *= random.nextFloat() * 0.2F`, `life = 0`, `field_4022 = 0`).
  5. **Falls im Flug (`else`, `L190-L385`):**
     1. `this.field_4022++` (Luft-Ticks, `L191`).
     2. **Block-Raycast (`L192-L199`):**
        `this.world.rayTrace(vec3d, vec3d2, false, true, false)` (`L194`)!
        - **Wichtiger Unterschied zu `ThrowableEntity`:** `bl2 = true` → Blöcke **ohne Kollisionsbox** (`block.getCollisionBox(...) == null`, z. B. hohes Gras, Blumen, Fackeln, Ranken) werden **ignoriert** — Pfeile fliegen durch sie hindurch! Bei Treffer wird `vec3d2` auf `blockHitResult.pos` verkürzt (`L197-L199`).
     3. **Entity-Raycast (`L201-L223`, läuft client- UND serverseitig):**
        - Suchbox (`L202`): `this.getBoundingBox().stretch(velocityX, velocityY, velocityZ).expand(1.0, 1.0, 1.0)`.
        - Filter (`L207`): `entity2.collides() && (entity2 != this.owner || this.field_4022 >= 5)`.
        - **Hitbox-Expansion (`L208-L209`):** `float g = 0.3F;` → `entity2.getBoundingBox().expand(0.3F, 0.3F, 0.3F)`.
        - Nächster Treffer zu `vec3d` via `squaredDistanceTo` (`e < d || d == 0.0`, `L212-L216`).
     4. **PvP-/Creative-Filter (`L225-L230`):** Ist das Ziel ein `PlayerEntity` mit `abilities.invulnerable` oder blockiert `owner.shouldDamagePlayer(target)` Friendly Fire, wird `blockHitResult = null` gesetzt (Pfeil fliegt hindurch).
     5. **Treffer-Auswertung (`L232-L313`):**
        - **Entity-Treffer (`L233-L289`):** Schaden & Knockback (siehe §2.4). Gibt `entity.damage(...)` `true` zurück: Pfeil steckt visuell (`setStuckArrows(+1)`, `L255`), Sound `"random.bowhit"`, und Pfeil wird entfernt (`L279-L281`, außer bei `EndermanEntity`). Gibt `damage(...)` `false` zurück (z. B. i-Frames): Pfeil **prallt ab** (`velocity *= -0.1F`, `yaw += 180.0F`, `prevYaw += 180.0F`, `field_4022 = 0`, `L283-L288`).
        - **Block-Treffer (`L290-L312`):** Speichert Block & Metadata, setzt `velocity = (float)(hitPos - pos)` (`L298-L300`), zieht Position um `0.05F` entlang Einheits-Velocity zurück (`pos -= vel / |vel| * 0.05F`, `L301-L304`), setzt `inGround = true`, `shake = 7` (`L307`), `setCritical(false)`, ruft `block.onEntityCollision(...)` auf (löst Holzknöpfe/Druckplatten aus).
     6. **Crit-Partikel (`L315-L328`):** 4 `CRIT`-Partikel entlang des Velocity-Segments falls `isCritical()`.
     7. **Positions-Update (`L330-L332`):** `x += velocityX; y += velocityY; z += velocityZ;`.
     8. **Rotation / Pitch- & Yaw-Update (`L333-L354`):** Identische `atan2`- + `0.2F`-Glättungslogik wie `ThrowableEntity`.
     9. **Drag, Feuer-Löschen & Gravitation (`L355-L384`):**
        ```java
        float m = 0.99F; // L355
        float g = 0.05F; // L356
        if (this.isTouchingWater()) {
            // 4 BUBBLE-Partikel bei pos - velocity * 0.25F (L358-L370)
            m = 0.6F; // L372
        }
        if (this.tickFire()) {
            this.extinguish();
        }
        this.velocityX *= m; // L379
        this.velocityY *= m; // L380
        this.velocityZ *= m; // L381
        this.velocityY -= g; // L382
        this.updatePosition(this.x, this.y, this.z); // L383
        this.checkBlockCollision(); // L384
        ```
        - **Erst Drag, dann Gravitation!** Luft-Drag `0.99F` (`float`), Wasser-Drag `0.6F` (`float` — stärker als `0.8F` bei `ThrowableEntity`), Gravitation `0.05F` (`float` — stärker als `0.03F` bei `ThrowableEntity`).

### 2.4 Treffer-Auswertung: Schaden & Knockback (Basis vs. `Power` & `Punch`)
- **Fundstellen:**
  - `net/minecraft/item/BowItem.java :: BowItem.onUseStopped : L42-L54`
  - `net/minecraft/entity/projectile/AbstractArrowEntity.java :: AbstractArrowEntity.damage : L41`, `tick : L233-L281`
  - `net/minecraft/entity/damage/DamageSource.java :: DamageSource.arrow : L52-L54`
  - `net/minecraft/entity/LivingEntity.java :: LivingEntity.damage : L662-L686`, `method_6109 : L759-L774`

```java
// BowItem.java : L42-L54
int j = EnchantmentHelper.getLevel(Enchantment.POWER.id, stack);
if (j > 0) {
    abstractArrowEntity.setDamage(abstractArrowEntity.getDamage() + j * 0.5 + 0.5);
}
int k = EnchantmentHelper.getLevel(Enchantment.PUNCH.id, stack);
if (k > 0) {
    abstractArrowEntity.setPunch(k);
}
if (EnchantmentHelper.getLevel(Enchantment.FLAME.id, stack) > 0) {
    abstractArrowEntity.setOnFireFor(100);
}

// AbstractArrowEntity.java : L234-L263
float h = MathHelper.sqrt(this.velocityX * this.velocityX + this.velocityY * this.velocityY + this.velocityZ * this.velocityZ);
int k = MathHelper.ceil(h * this.damage);
if (this.isCritical()) {
    k += this.random.nextInt(k / 2 + 2);
}
...
if (blockHitResult.entity.damage(damageSource, k)) {
    if (blockHitResult.entity instanceof LivingEntity) {
        ...
        if (this.punch > 0) {
            float l = MathHelper.sqrt(this.velocityX * this.velocityX + this.velocityZ * this.velocityZ);
            if (l > 0.0F) {
                blockHitResult.entity.addVelocity(
                    this.velocityX * this.punch * 0.6F / l,
                    0.1,
                    this.velocityZ * this.punch * 0.6F / l
                );
            }
        }
```

- **Exakte Schadensformel:**
  - Basis-Schadensfeld: `this.damage = 2.0` (`double`, `AbstractArrowEntity.java:41`).
  - Mit **`Power`-Verzauberung** (Stufe $j > 0$, `int`, `BowItem.java:42-45`):
    $$\text{damage} = 2.0 + j \cdot 0.5 + 0.5 \quad (\text{double})$$
    (Power I = `3.0`, Power II = `3.5`, Power III = `4.0`, Power IV = `4.5`, Power V = `5.0`).
  - Aufprallgeschwindigkeit: `float h = MathHelper.sqrt(vx*vx + vy*vy + vz*vz)` (`float`, `L234`).
  - Ganzzahliger Basisschaden: `int k = MathHelper.ceil((double)h * this.damage)` (`L235`, `MathHelper.ceil(double)` → `int`, `MathHelper.java:70`).
  - **Crit-Bonus** (falls `isCritical()`, `L236-L238`):
    $$k_{\text{crit}} = k + \text{random.nextInt}\!\left(\lfloor k / 2 \rfloor + 2\right)$$
    - Beispiel unverzauberter vollgespannter Schuss direkt nach Abschuss ($h \approx 3.0\text{F}$, $\text{damage} = 2.0$): $k = 6$, Crit addiert ganzzahlig zufällig $[0, 4]$ → **`6` bis `10`** Schaden (3–5 Herzen).
  - **`Flame`-Verzauberung:** Entzündet den Pfeil für `100` s (`BowItem.java:53`); bei Treffer brennt das Ziel (außer `EndermanEntity`) `5` s (`AbstractArrowEntity.java:247-249`).
  - **Ding-Sound für den Schützen:** Trifft ein `ServerPlayerEntity` einen anderen `PlayerEntity`, sendet der Server `new GameStateChangeS2CPacket(6, 0.0F)` (`L270-L275`).
- **Exakte Knockback-Berechnung (Basis vs. `Punch`):**
  1. **Basis-Knockback (immer bei erfolgreichem `damage()`, `L251`):**
     - `DamageSource.arrow(this, this.owner)` liefert `ProjectileDamageSource("arrow", this, owner).setProjectile()`, sodass `source.getAttacker()` den **Schützen (`this.owner`)** zurückgibt (oder `this`, falls `owner == null`, `L241-L245`).
     - In `LivingEntity.damage` (`L675-L686`) wird der Richtungsvektor `(d, e) = (owner.x - target.x, owner.z - target.z)` aus der **Schützenposition** (nicht der Pfeil-Flugrichtung!) berechnet und `LivingEntity.method_6109(owner, k, d, e)` ausgeführt (`velocity /= 2.0; velocityX -= d/g * 0.4F; velocityY += 0.4F; velocityZ -= e/g * 0.4F; clamp(velocityY <= 0.4F)`, siehe `MC189_PHYSICS_SPEC.md` §6.3).
  2. **`Punch`-Zusatz-Knockback (`this.punch > 0`, `AbstractArrowEntity.java:258-263`):**
     - Wird **zusätzlich nach** dem Basis-Knockback per `entity.addVelocity(...)` addiert (ohne erneute Halbierung und ohne `0.4F`-Y-Cap!):
       - Horizontale Pfeilgeschwindigkeit `float l = MathHelper.sqrt(vx * vx + vz * vz)` (`L259`).
       - Falls `l > 0.0F` (`L260-L262`):
         $$\Delta v_x = \frac{v_x \cdot \text{punch} \cdot 0.6\text{F}}{l}, \qquad \Delta v_y = 0.1\text{ (double)}, \qquad \Delta v_z = \frac{v_z \cdot \text{punch} \cdot 0.6\text{F}}{l}$$
     - **Richtungsunterschied:** `Punch` wirkt entlang der **horizontalen Pfeil-Velocity** `(vx/l, vz/l)`, während der Basis-Knockback aus `LivingEntity.damage` entlang der Linie **Schütze → Ziel** wirkt!

---

## 3. Vanilla-Feuerball (`ExplosiveProjectileEntity` & `FireballEntity`) & Explosion

### 3.1 Hitbox, Beschleunigungsvektor & Tick-Flugphysik (ohne Gravitation)
- **Fundstellen:**
  - `net/minecraft/entity/projectile/ExplosiveProjectileEntity.java :: <init> : L34-L37, L55-L80`, `tick : L83-L199`, `getDrag : L201-L203`
  - `net/minecraft/entity/projectile/FireballEntity.java :: FireballEntity : L11-L54`
  - `net/minecraft/entity/projectile/SmallFireballEntity.java :: SmallFireballEntity : L11-L65`
  - `net/minecraft/entity/mob/GhastEntity.java :: GhastEntity : L26, L49-L51, L303-L316`

```java
// ExplosiveProjectileEntity.java : L55-L80
public ExplosiveProjectileEntity(World world, double d, double e, double f, double g, double h, double i) {
    super(world);
    this.setBounds(1.0F, 1.0F);
    this.refreshPositionAndAngles(d, e, f, this.yaw, this.pitch);
    this.updatePosition(d, e, f);
    double j = MathHelper.sqrt(g * g + h * h + i * i);
    this.powerX = g / j * 0.1;
    this.powerY = h / j * 0.1;
    this.powerZ = i / j * 0.1;
}

public ExplosiveProjectileEntity(World world, LivingEntity livingEntity, double d, double e, double f) {
    super(world);
    this.target = livingEntity;
    this.setBounds(1.0F, 1.0F);
    this.refreshPositionAndAngles(livingEntity.x, livingEntity.y, livingEntity.z, livingEntity.yaw, livingEntity.pitch);
    this.updatePosition(this.x, this.y, this.z);
    this.velocityX = this.velocityY = this.velocityZ = 0.0;
    d += this.random.nextGaussian() * 0.4;
    e += this.random.nextGaussian() * 0.4;
    f += this.random.nextGaussian() * 0.4;
    double g = MathHelper.sqrt(d * d + e * e + f * f);
    this.powerX = d / g * 0.1;
    this.powerY = e / g * 0.1;
    this.powerZ = f / g * 0.1;
}
```

- **Entity-Hitbox:**
  - `ExplosiveProjectileEntity` & `FireballEntity` (Large/Ghast-Feuerball): **`width = 1.0F`, `height = 1.0F`** (`float`, `ExplosiveProjectileEntity.java:36, 57, 69`).
  - *(Abgrenzung: `SmallFireballEntity` setzt `0.3125F × 0.3125F`, `SmallFireballEntity.java:14, 19, 24`, und ist nicht zurückschlagbar.)*
- **Berechnung von `powerX/Y/Z` (Beschleunigung pro Tick):**
  - 7-Argument-Konstruktor (`L55-L64`, exakte Richtung `(g, h, i)`): Normalisierung mit `double j = MathHelper.sqrt(g*g + h*h + i*i)` (`MathHelper.sqrt` liefert `float`, verbreitert auf `double`), dann `power = dir / j * 0.1` (`double`, `L61-L63`).
  - `LivingEntity`-Konstruktor (`L66-L80`, z. B. Ghast): setzt `velocityX/Y/Z = 0.0`, addiert `random.nextGaussian() * 0.4` (`double`, `L73-L75`) auf jede Richtungs-Komponente `(d, e, f)` (Achtung: Streuung hängt damit von der Betragslänge von `(d, e, f)` ab!), normalisiert mit `MathHelper.sqrt`, und skaliert auf **`0.1`** (`double`, `L77-L79`): $\|\vec{\text{power}}\| = 0.1$ Blöcke/Tick².
- **Exakte Tick-Reihenfolge (`ExplosiveProjectileEntity.tick`, `L83-L199`):**
  1. **Existenz-Prüfung (`L84`):** Serverseitig muss `(target == null || !target.removed) && world.blockExists(new BlockPos(this))` gelten; sonst sofort `this.remove()` (`L197`).
  2. `super.tick()` (`L85`) und `this.setOnFireFor(1)` (`L86`).
  3. **`inGround`-Prüfung (`L87-L105`):** Falls `inGround` und Block unverändert → `life++`, Despawn bei `life == 600` (`L90`, `return`); sonst gelöst (`velocity *= random.nextFloat() * 0.2F`). Falls `!inGround` → `field_4041++` (Luft-Ticks, `L104`).
  4. **Block-Raycast (`L107-L114`):** `this.world.rayTrace(vec3d, vec3d2)` (`false, false, false`), verkürzt `vec3d2` bei Treffer auf `blockHitResult.pos` (`L112-L114`).
  5. **Entity-Raycast (`L116-L138`, client- und serverseitig):**
     - Suchbox (`L117`): `this.getBoundingBox().stretch(velocityX, velocityY, velocityZ).expand(1.0, 1.0, 1.0)`.
     - Filter (`L122`): `entity2.collides() && (!entity2.isPartOf(this.target) || this.field_4041 >= 25)` — Schütze wird 25 Ticks lang ignoriert (statt 5 Ticks bei Throwables/Pfeilen).
     - **Flug-Kollisions-Expansion (`L123-L124`):** `float f = 0.3F;` → `entity2.getBoundingBox().expand(0.3F, 0.3F, 0.3F)`.
     - Nächster Treffer via `squaredDistanceTo` (`L127-L131`).
  6. **Einschlag-Callback (`L140-L142`):** Falls `blockHitResult != null` → `this.onEntityHit(blockHitResult)` (**vor** Positions-Update!).
  7. **Positions-Update (`L144-L146`):** `x += velocityX; y += velocityY; z += velocityZ;`.
  8. **Rotation / Pitch- & Yaw-Update (`L147-L168`):** `atan2` + Unwrapping + `0.2F`-Glättung (`L167-L168`).
  9. **Beschleunigung & Luft-/Wasser-Drag (`L169-L195`):**
     ```java
     // ExplosiveProjectileEntity.java : L169-L195
     float h = this.getDrag(); // 0.95F (L201-L203)
     if (this.isTouchingWater()) {
         // 4 BUBBLE-Partikel bei pos - velocity * 0.25F (L171-L183)
         h = 0.8F; // L185
     }
     this.velocityX = this.velocityX + this.powerX; // L188
     this.velocityY = this.velocityY + this.powerY; // L189
     this.velocityZ = this.velocityZ + this.powerZ; // L190
     this.velocityX *= h; // L191
     this.velocityY *= h; // L192
     this.velocityZ *= h; // L193
     this.world.addParticle(ParticleType.SMOKE, this.x, this.y + 0.5, this.z, 0.0, 0.0, 0.0); // L194
     this.updatePosition(this.x, this.y, this.z); // L195
     ```
     - **Expliziter Beleg für fehlende Gravitation:** In der gesamten Methode `ExplosiveProjectileEntity.tick()` (`L83-L199`) sowie in `FireballEntity` (`L1-L54`) wird **keinerlei Gravitation** von `velocityY` subtrahiert! Die Flugbahn folgt ausschließlich einer Geraden entlang $\vec{\text{power}}$ (abgesehen von einer initialen Velocity, die nicht kollinear zu $\vec{\text{power}}$ ist).
     - **Exakte Reihenfolge:** Erst **Beschleunigung addieren** (`velocity += power`, `L188-L190`), **dann** mit Drag multiplizieren (`velocity *= h`, `L191-L193`, `0.95F` in Luft, `0.8F` in Wasser).
     - **Endgeschwindigkeit (Terminal Velocity) in Luft** bei $\|\vec{\text{power}}\| = 0.1$:
       $$v_{\infty} = \frac{0.1 \cdot 0.95\text{F}}{1.0 - 0.95\text{F}} = 1.9 \text{ Blöcke/Tick} \quad (38.0 \text{ Blöcke/s})$$

### 3.2 Zurückschlagen (Deflecting)
- **Fundstellen:**
  - `net/minecraft/entity/projectile/ExplosiveProjectileEntity.java :: collides : L241-L243`, `getTargetingMargin : L246-L248`, `damage : L251-L276`
  - `net/minecraft/entity/projectile/SmallFireballEntity.java :: collides : L57-L59`, `damage : L62-L64`
  - `net/minecraft/entity/LivingEntity.java :: LivingEntity.getRotation : L1538-L1540`, `getRotationVector : L1543-L1551`
  - `net/minecraft/entity/Entity.java :: Entity.getRotationVector(float, float) : L1007-L1013`, `isAttackable : L1622-L1624`
  - `net/minecraft/client/render/GameRenderer.java :: GameRenderer.updateTargetedEntity : L380-L384`
  - `net/minecraft/entity/player/PlayerEntity.java :: PlayerEntity.attack : L926-L974`

```java
// ExplosiveProjectileEntity.java : L241-L276
@Override
public boolean collides() { return true; }

@Override
public float getTargetingMargin() { return 1.0F; }

@Override
public boolean damage(DamageSource source, float amount) {
    if (this.isInvulnerableTo(source)) {
        return false;
    } else {
        this.scheduleVelocityUpdate();
        if (source.getAttacker() != null) {
            Vec3d vec3d = source.getAttacker().getRotation();
            if (vec3d != null) {
                this.velocityX = vec3d.x;
                this.velocityY = vec3d.y;
                this.velocityZ = vec3d.z;
                this.powerX = this.velocityX * 0.1;
                this.powerY = this.velocityY * 0.1;
                this.powerZ = this.velocityZ * 0.1;
            }
            if (source.getAttacker() instanceof LivingEntity) {
                this.target = (LivingEntity)source.getAttacker();
            }
            return true;
        } else {
            return false;
        }
    }
}
```

- **Vergrößerte Melee-Hitbox:**
  - `ExplosiveProjectileEntity.collides()` gibt `true` zurück (`L242`), `Entity.isAttackable()` gibt `true` zurück (`Entity.java:1623`).
  - `ExplosiveProjectileEntity.getTargetingMargin()` überschreibt den Standardwert `0.1F` (`Entity.java:1391`) auf **`1.0F`** (`float`, `L247`)!
  - In `GameRenderer.updateTargetedEntity` (`L381-L383`) wird die `1.0F × 1.0F × 1.0F`-AABB auf jeder der 6 Seiten um `1.0F` expandiert → **effektive Ziel-Hitbox zum Zurückschlagen: `3.0F × 3.0F × 3.0F` Blöcke!**
- **Umlenkungs-Bedingungen & neuer Vektor:**
  - Bedingung 1: `!this.isInvulnerableTo(source)` (`L252`, `Entity.java:1643-1645`).
  - Bedingung 2: `source.getAttacker() != null` (`L256`). *(Da `amount` nicht geprüft wird, lenkt auch ein `0.0F`-Schneeball oder ein Pfeil den Feuerball um — und zwar in die aktuelle Blickrichtung von `source.getAttacker()`!)*
  - Blickrichtung (`L257`): `LivingEntity.getRotation()` (`LivingEntity.java:1538-1545`) ruft `Entity.getRotationVector(this.pitch, this.headYaw)` (`Entity.java:1007-1013`) auf:
    ```java
    float f = MathHelper.cos(-yaw * (float)(Math.PI / 180.0) - (float)Math.PI);
    float g = MathHelper.sin(-yaw * (float)(Math.PI / 180.0) - (float)Math.PI);
    float h = -MathHelper.cos(-pitch * (float)(Math.PI / 180.0));
    float i = MathHelper.sin(-pitch * (float)(Math.PI / 180.0));
    return new Vec3d(g * h, i, f * h); // Einheitsvektor (Länge 1.0)
    ```
  - **Geschwindigkeits- & Beschleunigungsfaktor:**
    - `velocityX/Y/Z = vec3d.x/y/z` (`L259-L261`) → Startgeschwindigkeit direkt nach Deflect = **`1.0`** Block/Tick (Faktor `1.0` auf den Einheits-Blickvektor).
    - `powerX/Y/Z = velocityX/Y/Z * 0.1` (`double`, `L262-L264`) → Beschleunigungsfaktor **`0.1`** (strebt gegen Terminal Velocity `1.9` Blöcke/Tick).
  - **Owner-Wechsel:** Ist `source.getAttacker() instanceof LivingEntity`, wird `this.target = (LivingEntity)source.getAttacker()` gesetzt (`L267-L269`).
  - **Melee-Sprint-/Knockback-Seiteneffekt (`PlayerEntity.attack`, `L966-L973`):** Weil `damage()` `true` zurückgibt, führt `PlayerEntity.attack` bei `i > 0` (Angreifer sprintet oder hält Knockback-Verzauberung) unmittelbar danach `entity.addVelocity(-sin(yawRad) * i * 0.5F, 0.1, cos(yawRad) * i * 0.5F)` auf dem Feuerball aus (zusätzlicher Initial-Impuls, während `power` in Blickrichtung bleibt) und bremst den Spieler (`velocityXZ *= 0.6`, `setSprinting(false)`).
  - *(Hinweis: `SmallFireballEntity` überschreibt `collides() = false` (`L58`) und `damage() = false` (`L63`) und kann nicht zurückgeschlagen werden.)*

### 3.3 Vanilla-Einschlag & Explosions-Knockback (Kurzreferenz)
- **Fundstellen:**
  - `net/minecraft/entity/projectile/FireballEntity.java :: explosionPower : L12`, `onEntityHit : L28-L39`
  - `net/minecraft/world/explosion/Explosion.java :: collectBlocksAndDamageEntities : L108-L145`
  - `net/minecraft/world/World.java :: World.method_3612 : L1580-L1607`
  - `net/minecraft/enchantment/ProtectionEnchantment.java :: method_4658 : L82-L89`
  - `net/minecraft/server/world/ServerWorld.java :: createExplosion : L790-L807`
  - `net/minecraft/network/packet/s2c/play/ExplosionS2CPacket.java :: <init> : L29-L39`
  - `net/minecraft/client/network/ClientPlayNetworkHandler.java :: onExplosion : L812-L820`

```java
// FireballEntity.java : L12, L28-L39
public int explosionPower = 1;

@Override
protected void onEntityHit(BlockHitResult hitResult) {
    if (!this.world.isClient) {
        if (hitResult.entity != null) {
            hitResult.entity.damage(DamageSource.fire(this, this.target), 6.0F);
            this.dealDamage(this.target, hitResult.entity);
        }
        boolean bl = this.world.getGameRules().getBoolean("mobGriefing");
        this.world.createExplosion(null, this.x, this.y, this.z, this.explosionPower, bl, bl);
        this.remove();
    }
}

// Explosion.java : L108, L121-L141
float r = this.power * 2.0F;
...
double x = entity.distanceTo(this.x, this.y, this.z) / r;
if (x <= 1.0) {
    double y = entity.x - this.x;
    double z = entity.y + entity.getEyeHeight() - this.y;
    double aa = entity.z - this.z;
    double ab = MathHelper.sqrt(y * y + z * z + aa * aa);
    if (ab != 0.0) {
        y /= ab; z /= ab; aa /= ab;
        double ac = this.world.method_3612(vec3d, entity.getBoundingBox());
        double ad = (1.0 - x) * ac;
        entity.damage(DamageSource.explosion(this), (int)((ad * ad + ad) / 2.0 * 8.0 * r + 1.0));
        double ae = ProtectionEnchantment.method_4658(entity, ad);
        entity.velocityX += y * ae;
        entity.velocityY += z * ae;
        entity.velocityZ += aa * ae;
        if (entity instanceof PlayerEntity && !((PlayerEntity)entity).abilities.invulnerable) {
            this.affectedPlayers.put((PlayerEntity)entity, new Vec3d(y * ad, z * ad, aa * ad));
        }
    }
}
```

- **Vanilla-Einschlag (`FireballEntity`):**
  - Direkter Entity-Treffer verursacht zunächst **`6.0F`** Feuerschaden (`DamageSource.fire(this, this.target)`, `L31`) + `dealDamage` (`L32`, Thorns/Enchantment-Hooks).
  - Standard-Explosionsstärke: `explosionPower = 1` (`int`, `L12`; Ghast `fireballStrength = 1`, `GhastEntity.java:26`).
  - `world.createExplosion(null, this.x, this.y, this.z, 1, mobGriefing, mobGriefing)` (`L36`) → `causingEntity == null`, Feuer & Blockzerstörung abhängig von `mobGriefing`.
- **Vanilla-Explosions-Knockback-Formel (`Explosion.java:108-145`):**
  - **Wirkungsradius für Entities:** `float r = this.power * 2.0F` (`L108`; `2.0F` Blöcke bei `power = 1.0F`).
  - **Normierte Distanz (`double`, `L121`):** $x = \text{entity.distanceTo}(e_x, e_y, e_z) / r$ (gemessen zu den **Füßen** `(entity.x, entity.y, entity.z)` via `MathHelper.sqrt`, `Entity.java:926-930`); Entities mit $x > 1.0$ werden ignoriert (`L122`).
  - **Einheitsrichtung $(\hat{d}_x, \hat{d}_y, \hat{d}_z)$ (`L123-L130`):** Vom Explosionszentrum zur **Augenposition** `(entity.x, entity.y + eyeHeight, entity.z)`!
  - **Sichtbarkeits-/Exposure-Faktor (`float`, `L131`):** `ac = world.method_3612(center, entity.getBoundingBox())` in `[0.0F, 1.0F]` (Ray-Raster über die Entity-AABB, `World.java:1580-1607`).
  - **Impact-Faktor (`L132`):** $a_d = (1.0 - x) \cdot a_c$.
  - **Explosionsschaden (`int`, `L133`):** $\lfloor ((a_d^2 + a_d) / 2.0) \cdot 8.0 \cdot r + 1.0 \rfloor$ (bei `power = 1`, `r = 2.0F`, `ad = 1.0`: max. `17` Schaden vor Difficulty-Skalierung; `DamageSource.explosion` ist `scaleWithDifficulty = true`).
  - **Velocity-Impuls:**
    - Serverseitig (`L134-L137`): `ae = ProtectionEnchantment.method_4658(entity, ad)` = `ad - MathHelper.floor(ad * (blastProtLevel * 0.15F))` (`ProtectionEnchantment.java:82-89` — wegen `MathHelper.floor` bei `ad <= 1.0` und `level <= 4` in 1.8.9 effektiv unverändert `ae == ad`!), dann `entity.velocity += dir * ae`.
    - Clientseitig für Spieler (`ServerWorld.java:798-804`, `ExplosionS2CPacket.java:34-38`, `ClientPlayNetworkHandler.java:817-819`): Server sendet `(float)(dir * ad)` im `ExplosionS2CPacket` (an Spieler innerhalb `64` Blöcken, `squaredDistanceTo < 4096.0`), Client addiert `velocityX/Y/Z += packet.getPlayerVelocityX/Y/Z()`.

---

## 4. Abgrenzung: Konfigurierbare Server-/BedWars-Overrides (nicht im Vanilla-Code)

In Vanilla 1.8.9 wirft der Spieler überhaupt keine Feuerbälle: `FireChargeItem.use` (`net/minecraft/item/FireChargeItem.java:16-37`) platziert beim Rechtsklick auf einen Block ausschließlich `Blocks.FIRE` und spawnt keine `FireballEntity`. Ebenso lösen Vanilla-Schneebälle gegen Spieler wegen `PlayerEntity.java:783-785` (`if (amount == 0.0F) return false`) keinen Knockback aus, und weder Schneebälle noch Enderperlen besitzen einen Vanilla-Cooldown.

Für BedWars- (z. B. Hypixel) und PvP-Trainingsmodi müssen diese **serverseitigen Plugin-Mechaniken strikt als konfigurierbare Profile** außerhalb der Vanilla-Konstanten-Datei getrennt werden. **Im lokalen 1.8.9-Quellcode existieren hierfür keine Werte (`NICHT_IM_CODE_GEFUNDEN` / rein serverseitig):**

| Profil / Parameter | Vanilla 1.8.9 (Code-belegt) | Typischer Server-/BedWars-Override (konfigurierbar, **keine** Vanilla-Konstante) |
| --- | --- | --- |
| **`FireballProfile.throwFromItem`** | `FireChargeItem` platziert nur `Blocks.FIRE` (`FireChargeItem.java:25-27`) | Rechtsklick auf Fire Charge spawnt `FireballEntity` in Spieler-Blickrichtung |
| **`FireballProfile.cooldownTicks`** | Nicht vorhanden (kein Item-Wurf) | Serverseitiger Wurf-Cooldown pro Spieler |
| **`FireballProfile.spawnOffsetForward`** | Ghast: `4.0` Blöcke vor Ghast (`GhastEntity.java:303-314`); Spieler: nicht vorhanden | Konfigurierbarer Spawn-Vorwärts-/Augen-Offset vor dem Spieler |
| **`FireballProfile.initialVelocity` / `acceleration` / `drag`** | `velocity = 0.0` (Ghast-Konstruktor) bzw. `1.0` (Deflect), `\|power\| = 0.1`, `drag = 0.95F`, keine Gravitation | Konfigurierbare konstante/angepasste Fluggeschwindigkeit, Beschleunigung oder Streuung = `0` |
| **`FireballProfile.explosionRadius` / `explosionPower`** | `explosionPower = 1` → Entity-Radius `r = 2.0F` (`FireballEntity.java:12`, `Explosion.java:108`) | Angepasster Explosions- und Knockback-Radius (inkl. Block-Whitelist für Wolle/Holz/Endstone) |
| **`FireballProfile.knockbackHorizontal` / `knockbackVertical`** | Vanilla-Explosion: `velocity += dir * (1 - dist/r) * exposure` (Richtung zur Augenhöhe) | Eigene horizontale & vertikale Knockback-Faktoren (z. B. für Fireball-Jumping), oft unabhängig von der Vanilla-Exposure-Formel |
| **`FireballProfile.selfDamage` / `enemyDamage`** | Direkt `6.0F` + Vanilla-Explosion `floor(((ad^2+ad)/2)*8*r + 1)` | Gekappter/reduzierter Eigenschaden beim Fireball-Jump und skalierter PvP-Schaden |
| **`SnowballProfile.playerKnockbackEnabled` / `kbProfile`** | **Deaktiviert** gegen Spieler wegen `if (amount == 0.0F) return false` (`PlayerEntity.java:783-785`) | Spigot/Paper/PvP-Server patchen den 0-Schaden-Abbruch, sodass Schneebälle & Eier gegen Spieler i-Frames + Knockback (Basis `0.4F` oder eigenes KB-Profil) triggern |
| **`EnderPearlProfile.cooldownTicks` / `selfDamage` / `endermiteChance`** | Kein Cooldown, `5.0F` Fallschaden (`EnderPearlEntity.java:66`), `0.05F` Endermite-Chance (`L53`) | Optionale Server-Cooldowns (z. B. 1.9+-artige Cooldowns oder PvP-Plugin-Timer), deaktivierte Endermites, ggf. angepasster Eigenschaden |
