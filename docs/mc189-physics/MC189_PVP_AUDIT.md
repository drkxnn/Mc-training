# Minecraft 1.8.9 PvP-Tiefenprüfung & Code-Audit

- **Quellcode-Basis:** `D:\mc code\mc-1.8.9-src` (Legacy-Fabric-Yarn `1.8.9+build.604-v2`)
- **Geprüfte Engine:** `src/core/physics/mc189/` (`constants.ts`, `entities.ts`, `combat.ts`, `raycast.ts`, `simulation.ts`, `inputBridge.ts`, `replay.ts`)
- **Zweck:** Zeile-für-Zeile-Verifikation aller 9 PvP-Kernmechaniken gegen den echten 1.8.9-Java-Code sowie Dokumentation jeder Abweichung/Lücke für Phase 1B.

---

## 1. Immunität & Damage-Override
- **Quellcode:**
  - `net/minecraft/entity/LivingEntity.java :: defaultMaxHealth : L75`, `baseTick : L228-L234`, `damage : L634-L648`
  - `net/minecraft/entity/player/ServerPlayerEntity.java :: tick : L206-L208`
  - `net/minecraft/entity/player/PlayerEntity.java :: damage : L783-L785`, `attack : L943`
- **Verifiziertes Verhalten:**
  - `defaultMaxHealth = 20` (`int`, MCP `maxHurtResistantTime`). Immunfenster aktiv solange `timeUntilRegen > defaultMaxHealth / 2.0F` (`> 10.0F`, also 10 Ticks = 500 ms).
  - Während `timeUntilRegen > 10.0F`: `amount <= lastDamage` → `return false`; `amount > lastDamage` → Differenz `amount - lastDamage` wird ohne Knockback, ohne `hurtTime`-Reset und ohne `timeUntilRegen`-Reset abgezogen (`bl = false`).
  - `PlayerEntity.attack` prüft `if (f > 0.0F || g > 0.0F)` (`L943`), bevor Schaden oder Knockback ausgelöst wird.
- **Abgleich mit `src/core/physics/mc189/combat.ts`:**
  - `applyDamage` entspricht dem Quellcode exakt (`20`, `> 10.0F`, Differenzschaden ohne KB).
  - **Lücke:** `snapshotAttack` / `resolveAttack` / `attackEntity` prüften nicht explizit den `f > 0.0F || g > 0.0F`-Guard vor Schaden/Slowdown.

## 2. Schwertblocken (`isBlocking()`)
- **Quellcode:**
  - `net/minecraft/entity/player/PlayerEntity.java :: method_2611 : L183-L185`, `tick : L195-L208`, `applyDamage : L830-L835`
  - `net/minecraft/item/SwordItem.java :: getUseAction : L72-L74`, `getMaxUseTime : L77-L79`, `onStartUse : L82-L85`
  - `net/minecraft/entity/player/ClientPlayerEntity.java :: tickMovement : L545-L549`
  - `net/minecraft/client/MinecraftClient.java :: tick : L1582-L1602`
- **Verifiziertes Verhalten:**
  - Schadensformel vor Rüstung (`!source.bypassesArmor() && isBlocking() && damage > 0.0F`): `damage = (1.0F + damage) * 0.5F` (`float`).
  - Bewegungs-Slowdown: `movementSideways *= 0.2F; movementForward *= 0.2F; field_1763 = 0;`.
  - Block-Hit-Timing: Während `isUsingItem()` werden alle `attackKey`/`useKey`/`pickItemKey`-Klicks verworfen (auch im Release-Tick). Ein Slotwechsel weg vom Schwert bricht Blocken in `PlayerEntity.tick()` (`L197-L207`) sofort ab.
- **Abgleich mit `src/core/physics/mc189/`:**
  - Formel `(1.0F + damage) * 0.5F`, `0.2F`-Slowdown und Klick-Verwerfen sind bereits korrekt.
  - **Lücken:**
    1. `simulation.ts` brach `isBlocking` bei Wechsel von `heldItem` weg von `'sword'` während gehaltenem RMB nicht ab.
    2. `applyDamage` lieferte kein `rawDamage`/`swordBlocked` für das Telemetrie-Event `blockHitApplied`.

## 3. Critical Hits
- **Quellcode:** `net/minecraft/entity/player/PlayerEntity.java :: PlayerEntity.attack : L944-L955`
- **Verifiziertes Verhalten:**
  - Alle 7 Bedingungen: `fallDistance > 0.0F`, `!onGround`, `!isClimbing()`, `!isTouchingWater()`, `!hasStatusEffect(BLINDNESS)`, `vehicle == null`, `entity instanceof LivingEntity`.
  - Sprint verhindert Crits in 1.8.9 **nicht**.
  - Multiplikator `f *= 1.5F` wird **vor** Addition von Verzauberungsschaden `g` (`Sharpness` etc.) angewendet.
- **Abgleich mit `src/core/physics/mc189/`:**
  - Bedingungen und Multiplikator-Reihenfolge stimmen überein.
  - **Lücken:**
    1. `isCriticalHit(e)` prüfte nicht optional direkt gegen `world.touchesWater(...)` (falls `e.inWater` nicht extern aktualisiert wurde).
    2. Fehlendes `criticalHit`-Telemetrie-Event in `simulation.ts`.

## 4. Reichweite, Hitbox & Low-Ground-Asymmetrie
- **Quellcode:**
  - `net/minecraft/client/render/GameRenderer.java :: updateTargetedEntity : L336-L421`
  - `net/minecraft/entity/Entity.java :: getTargetingMargin : L1390-L1392`
  - `net/minecraft/entity/player/PlayerEntity.java :: getEyeHeight : L1628-L1639`
  - `net/minecraft/util/math/Vec3d.java :: distanceTo : L65-L70`
  - `net/minecraft/server/network/ServerPlayNetworkHandler.java :: onPlayerInteractEntity : L708-L714`
- **Verifiziertes Verhalten & Ursache der Low-Ground-Asymmetrie:**
  - Survival-Reach: `3.0` (`double`), `getTargetingMargin() = 0.1F` → expandierte Spieler-Box **`0.8 × 2.0 × 0.8`** (`[y - 0.1, y + 1.9]` vertikal).
  - Sneaken ändert in 1.8.9 die Hitbox-Höhe **nicht** (`1.8F` konstant), senkt aber `eyeHeight` von `1.62F` auf `1.54F`.
  - **Geometrische Asymmetrie (`ΔY = y_high - y_low > 0`):**
    - Der **Low-Ground-Spieler** hat sein Auge bei `y_low + 1.62F`. Solange `0 < ΔY <= 1.72`, liegt seine Augenhöhe **innerhalb** des gegnerischen expandierten Y-Intervalls `[y_high - 0.1, y_high + 1.9]`. Er kann rein horizontal (`pitch = 0°`) auf die nächste Seite der Box schlagen → maximale horizontale Mitten-Distanz $\Delta Z_{\text{low}} = 0.4 + 3.0 = \mathbf{3.40}$.
    - Der **High-Ground-Spieler** hat sein Auge bei `y_high + 1.62F`, oberhalb von `y_low + 1.9`. Er muss schräg nach unten zielen mit vertikalem Abstand $\delta y = \Delta Y - 0.28$ → maximale horizontale Mitten-Distanz $\Delta Z_{\text{high}} = 0.4 + \sqrt{3.0^2 - (\Delta Y - 0.28)^2}$:
      - Bei `ΔY = 1.0`: `δy = 0.72` → $\Delta Z_{\text{high}} \approx \mathbf{3.3123}$ (Low-Ground-Vorteil ≈ `0.0877` Blöcke).
      - Bei `ΔY = 1.5`: `δy = 1.22` → $\Delta Z_{\text{high}} \approx \mathbf{3.1407}$ (Low-Ground-Vorteil ≈ `0.2593` Blöcke).
  - `Vec3d.distanceTo` nutzt `MathHelper.sqrt` (`float`); in unserer Engine bleibt `Math.sqrt` bewusst erhalten, damit `parity.test.ts` (`1e-12`-Toleranz) unverändert erfüllt ist.
- **Abgleich mit `src/core/physics/mc189/raycast.ts`:**
  - **Lücke:** `getMouseOver` filterte tote Entities (`!entity.alive`) nicht heraus (`GameRenderer.java:374` prüft `entity.collides()`).

## 5. Bewegung, 45°-Strafe & Reibungsreihenfolge
- **Quellcode:**
  - `net/minecraft/client/input/KeyboardInput.java :: tick : L17-L40`
  - `net/minecraft/entity/player/ClientPlayerEntity.java :: tickMovement : L540-L582`
  - `net/minecraft/entity/LivingEntity.java :: travel : L1116-L1180`, `tickMovement : L1400-L1444`
  - `net/minecraft/entity/player/PlayerEntity.java :: initializeAttributes : L136`, `tickMovement : L451-L456`, `getMovementSpeed : L1289-L1291`
  - `net/minecraft/entity/Entity.java :: updateVelocity : L839-L855`
- **Verifiziertes Verhalten:**
  - Boden-MovementSpeed: `0.1F` (Basis), `0.13F` (Sprint), `0.03F` (Sneak = `0.1F * 0.3`).
  - Luftbeschleunigung (`flyingSpeed`): `0.02F` (Basis), `0.026F` (Sprint, mit 1-Tick-Verzögerung).
  - `0.98F`-Damping vor `travel()`: Geradeaus-Input hat Länge `0.98F`, 45°-Diagonale (`W+A`/`W+D`) hat $\sqrt{2} \cdot 0.98 \approx 1.3859 > 1.0$ und wird in `Entity.updateVelocity` auf **`1.0`** normalisiert (+`2.0408 %` Beschleunigung).
  - Reibungsfaktor `k` (`0.54600006F` am Boden, `0.91F` in der Luft) wird **vor** `move()` bestimmt und am Ende von `travel()` multipliziert.
  - Velocity-Cutoff `Math.abs(v) < 0.005 → 0.0` läuft vor `jump()` und `travel()`. Ruhe-`motionY` am Boden: `-0.08 * 0.98F = -0.0784000015258789`.
- **Abgleich mit `src/core/physics/mc189/`:**
  - Alle Konstanten und die Ausführungsreihenfolge sind bereits exakt implementiert.
  - **Struktur-Optimierung für Phase 1B:** Bewegungslogik sauber in `movement.ts` auslagern und aus `entities.ts` sowie `index.ts` re-exportieren.

## 6. Knockback Stufe 1 & 2
- **Quellcode:**
  - `net/minecraft/entity/LivingEntity.java :: damage : L675-L685`, `method_6109 : L759-L774`
  - `net/minecraft/entity/player/PlayerEntity.java :: attack : L938-L941, L968-L969`
  - `net/minecraft/network/packet/s2c/play/EntityVelocityUpdateS2CPacket.java :: <init> : L24-L52`
- **Verifiziertes Verhalten:**
  - Basis-KB (`method_6109`): `vx/vy/vz /= 2.0`, addiert `0.4F` entlang `(attacker - target)` bzw. `+0.4F` vertikal, danach Cap `vy <= 0.4F` (`0.4000000059604645`).
  - Extra-KB (`PlayerEntity.attack`): `i = kbEnchant + (isSprinting() ? 1 : 0)`. Bei `i > 0`: addiert `-sin(yaw * (float)PI / 180.0F) * i * 0.5F` / `+cos(...) * i * 0.5F` horizontal und `+0.1` (`double`) vertikal **nach** dem Cap.
  - Netzwerk-Quantisierung (Hinweis): `EntityVelocityUpdateS2CPacket` klemmt auf `[-3.9, 3.9]` und rundet über `(int)(d * 8000.0)` in `short`.
- **Abgleich mit `src/core/physics/mc189/combat.ts`:**
  - Formel stimmt exakt überein (nur Benennung `knockbackLevel` → `knockbackEnchantLevel` mit kompatiblem Getter/Setter).

## 7. KB-Reduce (Attack-Slowdown) & Multi-Click pro Tick
- **Quellcode:**
  - `net/minecraft/entity/player/PlayerEntity.java :: attack : L968-L973`
  - `net/minecraft/entity/player/OtherClientPlayerEntity.java :: damage : L37-L39`
  - `net/minecraft/client/MinecraftClient.java :: tick : L1380-L1388, L1596-L1598`
- **Verifiziertes Verhalten:**
  - Bei `bl3 && i > 0` führt der Angreifer `motionX *= 0.6; motionZ *= 0.6; setSprinting(false);` aus.
  - **`OtherClientPlayerEntity.damage()`** gibt clientseitig **immer `true`** zurück — auch während gegnerischer `hurtResistantTime > 10`!
  - `while (attackKey.wasPressed()) doAttack();` verarbeitet **alle** in diesem 50-ms-Tick eingegangenen Linksklicks:
    - **Ohne KB-Verzauberung (`kbEnchant = 0`):** 1. Klick bremst mit `0.6` und setzt `isSprinting = false` → für alle weiteren Klicks im selben Tick ist `i = 0` (maximal **`1× 0.6`** pro Tick).
    - **Mit KB-Verzauberung (`kbEnchant >= 1`, z. B. KB-Stick):** `i >= 1` bleibt für jeden Klick wahr → **`0.6^n`** stapelt sich innerhalb desselben Ticks!
- **Abgleich mit `src/core/physics/mc189/`:**
  - **Lücken:**
    1. `inputBridge.ts` und `simulation.ts` führten kein explizites `attackClicksThisTick: number`.
    2. `LivingEntityState` / `TickInput` / `AttackSnapshot` führten kein `knockbackEnchantLevel` (und kein `'kb_stick'`-Shorthand).
    3. `ServerPhysicsProfile` fehlten `clientSideAttackSlowdownDuringHurtTime: boolean` (Default `true`) und `maxAttackClicksPerTick: number` (Default `0` = unbegrenzt).
    4. `applyAttackerHitSlowdown` prüfte `hasDamage` (`attackDamage > 0 || enchantmentDamage > 0`) nicht.
    5. Fehlendes `kbReduceSlowdownApplied`-Telemetrie-Event.

## 8. Jump Reset (exakte Tick-Reihenfolge)
- **Quellcode:**
  - `net/minecraft/client/MinecraftClient.java :: tick : L1323, L1641`
  - `net/minecraft/client/network/ClientPlayNetworkHandler.java :: onVelocityUpdate : L403-L409`
  - `net/minecraft/entity/LivingEntity.java :: jump : L1089-L1106`, `travel : L1120-L1180`, `tickMovement : L1426-L1444`
- **Verifiziertes Verhalten:**
  - Eingehendes Knockback-Paket trifft in `interactionManager.tick()` (`L1323`) **vor** `world.tickEntities()` (`L1641`) ein; `onGround` bleibt dabei noch `true`.
  - In `tickMovement()` überschreibt `jump()` `motionY` auf `0.42F` und addiert bei aktivem Sprint `0.2F` Vorwärtsimpuls (gegen das eingehende KB).
  - In `travel()` ist `onGround` vor `move()` noch `true` → Bodenbeschleunigung (`~0.13F`) und Bodenreibung **`k = 0.54600006F`** am Tick-Ende!
  - **1 Tick zu früh gesprungen:** Beim Eintreffen des KB ist `onGround == false` → `jump()` triggert nicht und am Tick-Ende greift nur Luftwiderstand `0.91F` (größeres horizontales KB und höherer Peak-Y).
- **Abgleich mit `src/core/physics/mc189/`:**
  - Die grundlegende Tick-Reihenfolge (`jump` vor `travel`, `k` vor `move`) stimmt bereits.
  - **Lücken:**
    1. Fehlendes `pendingKnockback`-Flag auf `LivingEntityState` (inkl. Weitergabe über `applyServerVelocity` bei `simulatedPingMs > 0`).
    2. Fehlendes `jumpResetTriggered`-Telemetrie-Event.

## 9. Client-Mechaniken & Hitselect
- **Quellcode:**
  - `net/minecraft/client/MinecraftClient.java :: handleBlockBreaking : L1149-L1152`, `doAttack : L1168-L1195`, `tick : L1416-L1418, L1613`
  - `net/minecraft/entity/player/ClientPlayerEntity.java :: sendMovementPackets : L125-L135`, `tickMovement : L571-L582`
- **Verifiziertes Verhalten:**
  - `attackCooldown = 10` (MCP `leftClickCounter`) bei `MISS`, sofort auf `0` zurückgesetzt sobald `!attackKey.isPressed()` (`handleBlockBreaking(false)`).
  - Sprint-Desync (`MC-69459`): `sendMovementPackets` sendet `START_SPRINTING`/`STOP_SPRINTING` nur bei Flankenwechsel von `lastSprinting`. W-Tap, S-Tap, Blockhit und Sneak senken `forward < 0.8F` → Sprint-Reset; A/D bei gehaltenem W senkt `forward` nicht.
  - **Hitselect:** Ersten Gegentreffer annehmen und innerhalb der 10-Tick-Immunität (`hurtResistantTime > 10`) Gegentreffer setzen → eigenes `0.6`-Slowdown reduziert eigenes horizontales KB, und der Gegner wird nach oben gestoßen während der eigene Spieler früher landet.
- **Abgleich mit `src/core/physics/mc189/`:**
  - Miss-Penalty und Sprint-Desync (`serverSprintState` vs. `lastSprinting`) sind bereits exakt implementiert.
  - **Lücke:** Fehlendes `hitSelectWindowHit`-Telemetrie-Event in `simulation.ts`.

---

## Zusammenfassung der in Phase 1B umzusetzenden Fixes

| Bereich | Befund | Maßnahme in `src/core/physics/mc189/` |
| --- | --- | --- |
| Konstanten | Erweiterte Konstanten nicht gebunden | `MINING`, `BLOCKS`, `TOOLS`, `BED`, `TNT`, `LADDER`, `WATER_PHYSICS` in `constants.ts` exportieren |
| Multi-Click & KB-Reduce | Kein `attackClicksThisTick`, kein `knockbackEnchantLevel`, keine Profil-Flags | `inputBridge.ts`, `entities.ts`, `combat.ts`, `simulation.ts`, `constants.ts`, `validator.ts` erweitern |
| Damage-Guard & Blocken | Kein `hasDamage`-Guard, kein Slotwechsel-Abbruch beim Blocken | `combat.ts` (`hasDamage`, `rawDamage`, `swordBlocked`), `simulation.ts` (Slotwechsel-Reset) |
| Critical Hits | `isCriticalHit` prüft `world.touchesWater` nicht direkt | Optionaler `world`-Parameter in `isCriticalHit` und `snapshotAttack` |
| Raycast | Tote Entities nicht gefiltert | `!entity.alive` in `raycast.ts :: getMouseOver` überspringen |
| Jump Reset | Kein `pendingKnockback`-Tracking (inkl. Ping-Delay) | `movement.ts` extrahieren + `pendingKnockback` in `entities.ts`, `combat.ts`, `simulation.ts` |
| Telemetrie | 5 PvP-Events fehlen | `jumpResetTriggered`, `kbReduceSlowdownApplied`, `criticalHit`, `blockHitApplied`, `hitSelectWindowHit` in `simulation.ts` & `replay.ts` |
