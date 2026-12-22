import java.nio.file.*;
import java.util.StringJoiner;

/**
 * Standalone reference, no trainer inputs, imports or generated formulas.
 * Source paths below are relative to D:\mc code\mc-1.8.9-src\net\minecraft.
 * java scripts/mc189_oracle/Mc189Oracle.java <new-output.json>
 * Never overwrites an existing fixture. Rows are post-tick, except explicit initial states.
 */
final class Mc189Oracle {
    // util/math/MathHelper.java:10,17,21,24-29,404-406
    static final float[] SIN = new float[65536];
    static {
        for (int i = 0; i < SIN.length; i++) SIN[i] = (float)Math.sin(i * Math.PI * 2.0 / 65536.0);
    }
    static float sin(float r) { return SIN[(int)(r * 10430.378F) & 65535]; }
    static float cos(float r) { return SIN[(int)(r * 10430.378F + 16384F) & 65535]; }
    static float sqrt(double d) { return (float)Math.sqrt(d); }
    static StringJoiner rows() { return new StringJoiner(",\n", "[\n", "\n]"); }

    static class Body {
        double x = 0.5, y = 1, z = 0.5, vx, vy, vz;
        String sample(int tick, String more) {
            return "[" + tick + "," + x + "," + y + "," + z + "," + vx + "," + vy + "," + vz + more + "]";
        }
    }

    static final class Player extends Body {
        float yaw, air = 0.02F; // entity/LivingEntity.java:84
        boolean ground = true;
        Player(float yaw) {
            this.yaw = yaw;
            vy = -0.08 * 0.98F; // settled after one idle tick, entity/LivingEntity.java:1175-1178
        }
        String row(int t) { return sample(t, "," + ground); }

        // Restrict the world to an ordinary flat floor at Y=1. No effects, ceiling or side walls.
        void tick(float forward, boolean sprintKey, boolean jump, boolean use) {
            // entity/player/ClientPlayerEntity.java:542-548,555-581
            if (use) forward *= 0.2F;
            boolean sprint = sprintKey && !use && forward >= 0.8F;
            // entity/LivingEntity.java:1400-1410,1425-1444,1090-1103. Jump presses are isolated.
            if (Math.abs(vx) < 0.005) vx = 0;
            if (Math.abs(vy) < 0.005) vy = 0;
            if (Math.abs(vz) < 0.005) vz = 0;
            if (jump && ground) {
                vy = 0.42F;
                float r = yaw * (float)(Math.PI / 180.0);
                if (sprint) {
                    vx -= sin(r) * 0.2F;
                    vz += cos(r) * 0.2F;
                }
            }
            forward *= 0.98F;
            // entity/player/PlayerEntity.java:136,1289-1290, entity/LivingEntity.java:57,1120-1144
            // entity/attribute/EntityAttributeInstanceImpl.java:153-155, block/Block.java:230
            float speed = (float)(0.1F * (1.0 + (sprint ? 0.3F : 0F)));
            float drag = ground ? 0.6F * 0.91F : 0.91F;
            float accel = ground ? speed * (0.16277136F / (drag * drag * drag)) : air;
            // entity/Entity.java:839-854, sideways input is zero
            float sq = forward * forward;
            if (sq >= 1.0E-4F) {
                forward *= accel / Math.max(1F, sqrt(sq));
                float a = yaw * (float)Math.PI / 180F;
                vx -= forward * sin(a);
                vz += forward * cos(a);
            }
            // entity/Entity.java:440-460,546-550,566-577, util/math/Box.java:115-129, block/Block.java:1422
            double dy = vy;
            if (dy < 0 && y >= 1 && 1 - y > dy) dy = 1 - y;
            y += dy;
            x += vx;
            z += vz;
            ground = dy != vy && vy < 0;
            if (dy != vy) vy = 0;
            // entity/LivingEntity.java:1160-1180, entity/player/PlayerEntity.java:444-456
            vy -= 0.08;
            vy *= 0.98F;
            vx *= drag;
            vz *= drag;
            air = sprint ? (float)(0.02F + 0.02F * 0.3) : 0.02F;
        }
    }

    static String movement() {
        Player p = new Player(31.7F);
        var ticks = rows();
        for (int t = 1; t <= 40; t++) {
            p.tick(1, true, t == 7 || t == 24, false);
            ticks.add(p.row(t));
        }
        return "{\"yaw\":31.7,\"jumpTicks\":[7,24],\"ticks\":" + ticks + "}";
    }

    static String knockback() {
        var cases = rows();
        for (boolean ground : new boolean[]{true, false}) for (boolean sprint : new boolean[]{false, true}) {
            Player p = new Player(0);
            p.z = 2.5;
            p.vx = 0.12;
            p.vz = -0.08;
            p.ground = ground;
            if (!ground) { p.y = 2.25; p.vy = 0.21; }
            String before = p.row(0);
            // entity/LivingEntity.java:675-684,759-773. Attacker at (1.5,1,0.5).
            double dx = 1.5 - p.x, dz = 0.5 - p.z;
            float len = sqrt(dx * dx + dz * dz), base = 0.4F;
            p.vx /= 2.0; p.vy /= 2.0; p.vz /= 2.0;
            p.vx -= dx / len * base;
            p.vy += base;
            p.vz -= dz / len * base;
            if (p.vy > 0.4F) p.vy = 0.4F;
            // entity/player/PlayerEntity.java:940-943,966-973, entity/Entity.java:976-981
            if (sprint) {
                float a = 31.7F * (float)Math.PI / 180F;
                p.vx += -sin(a) * 1 * 0.5F;
                p.vy += 0.1;
                p.vz += cos(a) * 1 * 0.5F;
            }
            String after = p.row(0);
            var ticks = rows();
            double peak = p.y;
            for (int t = 1; t <= 40; t++) {
                p.tick(0, false, false, false);
                peak = Math.max(peak, p.y);
                ticks.add(p.row(t));
            }
            cases.add("{\"sprint\":" + sprint + ",\"before\":" + before + ",\"after\":" + after
                + ",\"peakY\":" + peak + ",\"ticks\":" + ticks + "}");
        }
        return cases.toString();
    }

    static String bow() {
        var cases = rows();
        for (int used : new int[]{20, 10}) for (int pitch : new int[]{0, -20}) {
            Player p = new Player(-27.4F);
            var draw = rows();
            for (int t = 1; t <= used; t++) {
                p.tick(1, true, false, true);
                draw.add(p.row(t));
            }
            // item/BowItem.java:26-38
            float charge = used / 20F;
            charge = (charge * charge + charge * 2F) / 3F;
            if (charge < 0.1) throw new AssertionError();
            if (charge > 1F) charge = 1F;
            // entity/player/PlayerEntity.java:1629, entity/projectile/AbstractArrowEntity.java:89-98,108-120
            Body a = new Body();
            float yawRad = p.yaw / 180F * (float)Math.PI, pitchRad = pitch / 180F * (float)Math.PI;
            a.x = p.x - cos(yawRad) * 0.16F;
            a.y = p.y + 1.62F - 0.1F;
            a.z = p.z - sin(yawRad) * 0.16F;
            a.vx = -sin(yawRad) * cos(pitchRad);
            a.vy = -sin(pitchRad);
            a.vz = cos(yawRad) * cos(pitchRad);
            float norm = sqrt(a.vx * a.vx + a.vy * a.vy + a.vz * a.vz);
            float speed = charge * 2F * 1.5F;
            // Divergence disabled, no shooter velocity inheritance.
            a.vx = a.vx / norm * speed; a.vy = a.vy / norm * speed; a.vz = a.vz / norm * speed;
            String spawn = a.sample(0, "");
            var ticks = rows();
            for (int t = 1; t <= 40; t++) {
                // entity/projectile/AbstractArrowEntity.java:191-224,330-332,355-356,379-382
                // Empty flight corridor: the segment ray to the next position always misses.
                double endX = a.x + a.vx, endY = a.y + a.vy, endZ = a.z + a.vz;
                a.x = endX; a.y = endY; a.z = endZ;
                a.vx *= 0.99F; a.vy *= 0.99F; a.vz *= 0.99F;
                a.vy -= 0.05F;
                ticks.add(a.sample(t, ""));
            }
            cases.add("{\"used\":" + used + ",\"pitch\":" + pitch + ",\"draw\":" + draw
                + ",\"spawn\":" + spawn + ",\"ticks\":" + ticks + "}");
        }
        return cases.toString();
    }

    static String reach() {
        // entity/Entity.java:146-147,234-235,1006-1011,1391, entity/player/PlayerEntity.java:1629
        // client/network/ClientPlayerInteractionManager.java:243, client/render/GameRenderer.java:341-364,382-384,393-408
        double half = 0.6F / 2F, border = 0.1F;
        double dx = sin(-(float)Math.PI) * -cos(0F) * 4.5F;
        double dz = cos(-(float)Math.PI) * -cos(0F) * 4.5F;
        var ticks = rows();
        for (int t = 1; t <= 40; t++) {
            // Alternating stationary targets. A lateral offset of 0.35 also requires the border.
            double centerZ = (t % 2 == 1 ? 2.99 : 3.01) + 0.4;
            double near = centerZ - half - border;
            // util/math/Box.java:188-217, util/math/Vec3d.java:69-73,111-120
            // X/Y parallel, nearest candidate is the minZ plane.
            double u = near / dz, x = dx * u, z = dz * u;
            boolean inside = dz * dz >= 1.0E-7F && u >= 0 && u <= 1
                && x >= 0.35 - half - border && x <= 0.35 + half + border
                && 1.62F >= -border && 1.62F <= 1.8F + border;
            double distance = sqrt(x * x + z * z);
            ticks.add("[" + t + "," + centerZ + "," + distance + "," + (inside && distance <= 3.0) + "]");
        }
        return ticks.toString();
    }

    public static void main(String[] args) throws Exception {
        String json = "{\n\"movement\":" + movement() + ",\n\"knockback\":" + knockback()
            + ",\n\"bow\":" + bow() + ",\n\"reach\":" + reach() + "\n}\n";
        Files.writeString(Path.of(args[0]), json, StandardOpenOption.CREATE_NEW);
    }
}
