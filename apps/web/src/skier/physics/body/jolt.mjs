// A thin wrapper over Jolt Physics (jolt-physics, the single-file wasm-compat
// build). Everything outside this file talks in plain arrays ([x, y, z] and
// [x, y, z, w]) and small handle objects; no Jolt type and no Jolt memory
// management leaks out.
//
// Loaded lazily: `await loadJolt()` the first time a world is wanted. Works
// in Node (tests) and in the browser (webpack splits the 3.2 MB module into
// its own chunk because of the dynamic import).
//
// Conventions
//   - A body's `position` is its frame origin (where the model puts it, a
//     joint for most bodies), not its centre of mass. Velocity is that of the
//     centre of mass, as the engine keeps it.
//   - Joint anchors and axes are given per body, in that body's own frame.
//   - A hinge's angle is the rotation of body 2 relative to body 1 about the
//     hinge axis, right-handed, zero where the two frames coincide.
//   - Motor springs are given as stiffness (N m/rad) and damping (N m s/rad).
//     They are solved implicitly by the engine. (Its frequency mode is NOT
//     used: it scales by the two bodies' own inertia, not by the limb that
//     hangs off the joint, so "3 Hz" on a hip came out as 17 N m/rad.)

let joltPromise = null;

/** Resolves to the Jolt module, instantiating the wasm once. */
export function loadJolt() {
  if (!joltPromise) joltPromise = import("jolt-physics/wasm-compat").then((m) => (m.default || m)());
  return joltPromise;
}

const TINY_STIFFNESS = 1e-3; // a spring of 0 would make the engine treat the motor as rigid

export async function createWorld(options = {}) {
  const J = await loadJolt();
  const {
    gravity = [0, -9.81, 0],
    layers = 2,
    collide = [[0, 1], [1, 1]],
    velocitySteps = 12,
    positionSteps = 3,
    groups = 32,
    maxBodies = 256,
  } = options;

  // ------------------------------------------------------------- scratch
  // Reused argument objects: the Emscripten bindings never free a `new`.
  const owned = [];
  const own = (o) => (owned.push(o), o);
  const v1 = own(new J.Vec3(0, 0, 0)), v2 = own(new J.Vec3(0, 0, 0)), v3 = own(new J.Vec3(0, 0, 0)), v4 = own(new J.Vec3(0, 0, 0));
  const r1 = own(new J.RVec3(0, 0, 0)), r2 = own(new J.RVec3(0, 0, 0));
  const q1 = own(new J.Quat(0, 0, 0, 1));
  const V = (o, a) => (o.Set(a[0], a[1], a[2]), o);
  const Q = (o, a) => (o.Set(a[0], a[1], a[2], a[3]), o);
  const arr3 = (v) => [v.GetX(), v.GetY(), v.GetZ()];
  const arr4 = (q) => [q.GetX(), q.GetY(), q.GetZ(), q.GetW()];

  // --------------------------------------------------------------- system
  const pairFilter = new J.ObjectLayerPairFilterTable(layers);
  for (const [a, b] of collide) pairFilter.EnableCollision(a, b);
  // One broad-phase layer for static bodies (object layer 0), one for the rest.
  const bpInterface = new J.BroadPhaseLayerInterfaceTable(layers, 2);
  const bpStatic = own(new J.BroadPhaseLayer(0)), bpMoving = own(new J.BroadPhaseLayer(1));
  for (let i = 0; i < layers; i++) bpInterface.MapObjectToBroadPhaseLayer(i, i === 0 ? bpStatic : bpMoving);
  const settings = new J.JoltSettings();
  settings.mMaxBodies = maxBodies;
  settings.mObjectLayerPairFilter = pairFilter;
  settings.mBroadPhaseLayerInterface = bpInterface;
  settings.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bpInterface, 2, pairFilter, layers);
  const jolt = new J.JoltInterface(settings);
  J.destroy(settings);
  const system = jolt.GetPhysicsSystem();
  const bi = system.GetBodyInterface();
  system.SetGravity(V(v1, gravity));
  const ps = system.GetPhysicsSettings();
  ps.mNumVelocitySteps = velocitySteps;
  ps.mNumPositionSteps = positionSteps;
  ps.mAllowSleeping = false; // sleeping would make runs depend on history in ways tests cannot see
  system.SetPhysicsSettings(ps);

  // Bodies of one articulated character share a collision group; the table
  // says which pairs inside it may touch.
  const groupFilter = new J.GroupFilterTable(groups);
  let nextSub = 0;

  const bodies = [];
  const joints = [];
  const states = new Set();
  let destroyed = false;

  // ---------------------------------------------------------------- shapes
  function shapeSettings(s) {
    let inner;
    if (s.box) inner = new J.BoxShapeSettings(V(v1, s.box), s.radius ?? Math.min(0.02, 0.4 * Math.min(...s.box)));
    else if (s.capsule) inner = new J.CapsuleShapeSettings(s.capsule.halfHeight, s.capsule.radius);
    else if (s.sphere) inner = new J.SphereShapeSettings(s.sphere);
    else throw new Error("shape needs box, capsule or sphere");
    return inner;
  }

  function buildShape(shapes, com) {
    let top;
    if (shapes.length === 1 && !shapes[0].at && !shapes[0].rot) top = shapeSettings(shapes[0]);
    else {
      top = new J.StaticCompoundShapeSettings();
      for (const s of shapes) top.AddShape(V(v2, s.at || [0, 0, 0]), Q(q1, s.rot || [0, 0, 0, 1]), shapeSettings(s), 0);
    }
    if (com) {
      // Put the centre of mass where the model says, not where the collision shape's is.
      const result = top.Create();
      if (result.HasError()) throw new Error("Jolt shape: " + result.GetError().c_str());
      const c = arr3(result.Get().GetCenterOfMass());
      top = new J.OffsetCenterOfMassShapeSettings(V(v2, [com[0] - c[0], com[1] - c[1], com[2] - c[2]]), top);
    }
    const result = top.Create();
    if (result.HasError()) throw new Error("Jolt shape: " + result.GetError().c_str());
    const shape = result.Get();
    shape.AddRef();
    J.destroy(top);
    return shape;
  }

  const MOTION = { static: J.EMotionType_Static, kinematic: J.EMotionType_Kinematic, dynamic: J.EMotionType_Dynamic };

  // ---------------------------------------------------------------- bodies
  function wrapBody(body, def) {
    const id = body.GetID();
    const index = bodies.length;
    body.SetUserData(index);
    const h = {
      index,
      name: def.name || `body${index}`,
      mass: def.mass || 0,
      inertia: def.inertia ? [...def.inertia] : [0, 0, 0],
      sub: def.sub ?? -1,
      position: () => arr3(body.GetPosition()),
      rotation: () => arr4(body.GetRotation()),
      com: () => arr3(body.GetCenterOfMassPosition()),
      velocity: () => arr3(body.GetLinearVelocity()),
      angularVelocity: () => arr3(body.GetAngularVelocity()),
      /** Velocity of a world point fixed to the body. */
      pointVelocity: (p) => arr3(bi.GetPointVelocity(id, V(r1, p))),
      setTransform(position, rotation) { bi.SetPositionAndRotation(id, V(r1, position), Q(q1, rotation), J.EActivation_Activate); },
      setVelocity(linear, angular) { bi.SetLinearAndAngularVelocity(id, V(v1, linear), V(v2, angular)); },
      /** Kinematic bodies: be at this transform after `dt`. */
      moveKinematic(position, rotation, dt) { bi.MoveKinematic(id, V(r1, position), Q(q1, rotation), dt); },
      setMotion(kind) { bi.SetMotionType(id, MOTION[kind], J.EActivation_Activate); h.motion = kind; },
      motion: def.motion || "dynamic",
      addForce(f) { body.AddForce(V(v1, f)); },
      addForceAt(f, p) { body.AddForce(V(v1, f), V(r1, p)); },
      addTorque(t) { body.AddTorque(V(v1, t)); },
      addImpulse(i) { bi.AddImpulse(id, V(v1, i)); },
      addImpulseAt(i, p) { bi.AddImpulse(id, V(v1, i), V(r1, p)); },
      addAngularImpulse(i) { bi.AddAngularImpulse(id, V(v1, i)); },
      setFriction(f) { body.SetFriction(f); },
      setRestitution(r) { body.SetRestitution(r); },
      setLayer(layer) { bi.SetObjectLayer(id, layer); h.layer = layer; },
      layer: def.layer ?? 1,
      setGravityFactor(f) { bi.SetGravityFactor(id, f); },
      _body: body,
      _id: id,
    };
    bodies.push(h);
    return h;
  }

  /**
   * def: { name, position, rotation, shapes: [{ box | capsule | sphere, at, rot, radius }],
   *        mass, inertia: [Ixx, Iyy, Izz] about the centre of mass in body axes,
   *        com: [x, y, z] in the body frame, layer, friction, restitution,
   *        motion: "dynamic" | "static" | "kinematic", grouped (join the articulated group),
   *        maxLinearVelocity, maxAngularVelocity, linearDamping, angularDamping, edgeRemoval }
   */
  function body(def) {
    const shape = buildShape(def.shapes, def.com);
    const motion = def.motion || "dynamic";
    const cs = new J.BodyCreationSettings(shape, V(r1, def.position || [0, 0, 0]), Q(q1, def.rotation || [0, 0, 0, 1]),
      MOTION[motion], def.layer ?? 1);
    if (motion !== "static") {
      cs.mAllowDynamicOrKinematic = true;
      cs.mOverrideMassProperties = J.EOverrideMassProperties_MassAndInertiaProvided;
      const mp = cs.mMassPropertiesOverride;
      mp.mMass = def.mass;
      mp.mInertia = J.Mat44.prototype.sScaleVec3(V(v1, def.inertia));
    }
    cs.mAllowSleeping = false;
    cs.mFriction = def.friction ?? 0.5;
    cs.mRestitution = def.restitution ?? 0;
    cs.mLinearDamping = def.linearDamping ?? 0;
    cs.mAngularDamping = def.angularDamping ?? 0;
    cs.mMaxLinearVelocity = def.maxLinearVelocity ?? 200;
    cs.mMaxAngularVelocity = def.maxAngularVelocity ?? 60;
    cs.mEnhancedInternalEdgeRemoval = !!def.edgeRemoval;
    let sub = -1;
    if (def.grouped) {
      sub = nextSub++;
      if (sub >= groups) throw new Error("too many grouped bodies");
      const group = cs.mCollisionGroup;
      group.SetGroupFilter(groupFilter);
      group.SetGroupID(0);
      group.SetSubGroupID(sub);
    }
    const b = bi.CreateBody(cs);
    bi.AddBody(b.GetID(), J.EActivation_Activate);
    J.destroy(cs);
    shape.Release();
    return wrapBody(b, { ...def, sub });
  }

  /** Whether two grouped bodies may collide. Stored in the world, so save it yourself if it changes. */
  function setCollide(a, b, on) {
    if (a.sub < 0 || b.sub < 0) return;
    if (on) groupFilter.EnableCollision(a.sub, b.sub);
    else groupFilter.DisableCollision(a.sub, b.sub);
  }

  /**
   * Static terrain from a height function, sampled on an n x n grid over
   * [x0, x0 + sizeX] x [z0, z0 + sizeZ]. n is rounded up to a power of two.
   */
  function heightfield({ heightAt, x0, z0, sizeX, sizeZ, n = 128, friction = 1, restitution = 0, layer = 0 }) {
    let count = 4;
    while (count < n) count *= 2;
    const hs = new J.HeightFieldShapeSettings();
    hs.mOffset.Set(x0, 0, z0);
    hs.mScale.Set(sizeX / (count - 1), 1, sizeZ / (count - 1));
    hs.mSampleCount = count;
    hs.mHeightSamples.resize(count * count);
    const samples = new Float32Array(J.HEAPF32.buffer, J.getPointer(hs.mHeightSamples.data()), count * count);
    for (let iz = 0; iz < count; iz++) {
      for (let ix = 0; ix < count; ix++) {
        samples[iz * count + ix] = heightAt(x0 + (ix * sizeX) / (count - 1), z0 + (iz * sizeZ) / (count - 1));
      }
    }
    const result = hs.Create();
    if (result.HasError()) throw new Error("Jolt heightfield: " + result.GetError().c_str());
    const shape = result.Get();
    const cs = new J.BodyCreationSettings(shape, V(r1, [0, 0, 0]), Q(q1, [0, 0, 0, 1]), J.EMotionType_Static, layer);
    cs.mFriction = friction;
    cs.mRestitution = restitution;
    const b = bi.CreateBody(cs);
    bi.AddBody(b.GetID(), J.EActivation_DontActivate);
    J.destroy(cs);
    J.destroy(hs);
    return wrapBody(b, { name: "terrain", motion: "static", layer });
  }

  // ---------------------------------------------------------------- joints
  const toWorld = (b, p) => {
    const pos = b.position(), rot = b.rotation();
    const [x, y, z, w] = rot;
    const tx = 2 * (y * p[2] - z * p[1]), ty = 2 * (z * p[0] - x * p[2]), tz = 2 * (x * p[1] - y * p[0]);
    return [pos[0] + p[0] + w * tx + (y * tz - z * ty), pos[1] + p[1] + w * ty + (z * tx - x * tz), pos[2] + p[2] + w * tz + (x * ty - y * tx)];
  };
  const dirWorld = (b, d) => {
    const [x, y, z, w] = b.rotation();
    const tx = 2 * (y * d[2] - z * d[1]), ty = 2 * (z * d[0] - x * d[2]), tz = 2 * (x * d[1] - y * d[0]);
    return [d[0] + w * tx + (y * tz - z * ty), d[1] + w * ty + (z * tx - x * tz), d[2] + w * tz + (x * ty - y * tx)];
  };

  function spring(ss, k, c) {
    ss.mMode = J.ESpringMode_StiffnessAndDamping;
    ss.mStiffness = Math.max(TINY_STIFFNESS, k);
    ss.mDamping = Math.max(0, c);
  }
  function motor(ms, m) {
    spring(ms.mSpringSettings, m.k, m.c);
    const cap = m.cap ?? 1e9;
    ms.mMinTorqueLimit = -cap;
    ms.mMaxTorqueLimit = cap;
  }

  function wrapJoint(constraint, def, extra) {
    system.AddConstraint(constraint);
    const h = {
      index: joints.length,
      name: def.name || `joint${joints.length}`,
      type: def.type,
      a: def.a, b: def.b,
      anchorA: [...def.anchorA], anchorB: [...def.anchorB],
      /** Distance between the two bodies' anchor points: how far the joint has been pulled apart. */
      stretch() {
        const pa = toWorld(def.a, def.anchorA), pb = toWorld(def.b, def.anchorB);
        return Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
      },
      anchorWorld: () => toWorld(def.b, def.anchorB),
      setEnabled(on) { constraint.SetEnabled(on); h.enabled = on; },
      enabled: true,
      resetWarmStart() { constraint.ResetWarmStart(); },
      _constraint: constraint,
      ...extra,
    };
    joints.push(h);
    return h;
  }

  /**
   * Hinge. def: { a, b, anchorA, anchorB, axisA, axisB, normalA, normalB, min, max, motor: { k, c, cap } }
   * Axes in each body's frame; the angle is zero where normalA and normalB line up.
   */
  function hinge(def) {
    const s = new J.HingeConstraintSettings();
    s.mSpace = J.EConstraintSpace_WorldSpace;
    s.mPoint1 = V(r1, toWorld(def.a, def.anchorA));
    s.mPoint2 = V(r2, toWorld(def.b, def.anchorB));
    s.mHingeAxis1 = V(v1, dirWorld(def.a, def.axisA));
    s.mHingeAxis2 = V(v2, dirWorld(def.b, def.axisB));
    s.mNormalAxis1 = V(v3, dirWorld(def.a, def.normalA));
    s.mNormalAxis2 = V(v4, dirWorld(def.b, def.normalB));
    s.mLimitsMin = def.min ?? -Math.PI;
    s.mLimitsMax = def.max ?? Math.PI;
    if (def.motor) motor(s.mMotorSettings, def.motor);
    const c = J.castObject(s.Create(def.a._body, def.b._body), J.HingeConstraint);
    J.destroy(s);
    if (def.motor) c.SetMotorState(J.EMotorState_Position);
    return wrapJoint(c, { ...def, type: "hinge" }, {
      angle: () => c.GetCurrentAngle(),
      setTarget(angle) { c.SetTargetAngle(angle); },
      setMotor(m) {
        if (!m) { c.SetMotorState(J.EMotorState_Off); return; }
        motor(c.GetMotorSettings(), m);
        c.SetMotorState(J.EMotorState_Position);
      },
      setLimits(min, max) { c.SetLimits(min, max); },
      /** A sprung limit (N m/rad, N m s/rad), or rigid when k is 0. */
      setLimitSpring(k, damping) {
        const ss = c.GetLimitsSpringSettings();
        ss.mMode = J.ESpringMode_StiffnessAndDamping;
        ss.mStiffness = k;
        ss.mDamping = damping;
        c.SetLimitsSpringSettings(ss);
      },
      /** Torques this step, N m: motor and limit about the axis, and what the two locked axes carry. */
      torques(dt) {
        const lock = c.GetTotalLambdaRotation();
        const off = Math.hypot(lock.GetX(), lock.GetY()) / dt;
        return { motor: c.GetTotalLambdaMotor() / dt, limit: c.GetTotalLambdaRotationLimits() / dt, offAxis: off };
      },
      force(dt) { const l = c.GetTotalLambdaPosition(); return Math.hypot(l.GetX(), l.GetY(), l.GetZ()) / dt; },
    });
  }

  /**
   * Swing/twist (ball with an elliptical cone and a twist range).
   * def: { a, b, anchorA, anchorB, twistA, twistB, planeA, planeB,
   *        coneAboutPlane, coneAboutNormal, twistMin, twistMax, swing: { k, c, cap }, twist: { k, c, cap } }
   * The twist axis is constraint x, the plane axis y, their cross product
   * (the "normal" axis) z. coneAboutPlane is the half-angle of swing about
   * y, coneAboutNormal about z. Body 2 at rest relative to body 1 need not
   * have its axes lined up: the cone opens around twistA.
   */
  function swingTwist(def) {
    const s = new J.SwingTwistConstraintSettings();
    s.mSpace = J.EConstraintSpace_WorldSpace;
    s.mPosition1 = V(r1, toWorld(def.a, def.anchorA));
    s.mPosition2 = V(r2, toWorld(def.b, def.anchorB));
    s.mTwistAxis1 = V(v1, dirWorld(def.a, def.twistA));
    s.mTwistAxis2 = V(v2, dirWorld(def.b, def.twistB));
    s.mPlaneAxis1 = V(v3, dirWorld(def.a, def.planeA));
    s.mPlaneAxis2 = V(v4, dirWorld(def.b, def.planeB));
    s.mSwingType = J.ESwingType_Cone;
    s.mPlaneHalfConeAngle = def.coneAboutPlane;
    s.mNormalHalfConeAngle = def.coneAboutNormal;
    s.mTwistMinAngle = def.twistMin;
    s.mTwistMaxAngle = def.twistMax;
    motor(s.mSwingMotorSettings, def.swing);
    motor(s.mTwistMotorSettings, def.twist);
    const c = J.castObject(s.Create(def.a._body, def.b._body), J.SwingTwistConstraint);
    J.destroy(s);
    c.SetSwingMotorState(J.EMotorState_Position);
    c.SetTwistMotorState(J.EMotorState_Position);
    const toA = arr4(c.GetConstraintToBody1()), toB = arr4(c.GetConstraintToBody2());
    return wrapJoint(c, { ...def, type: "swingTwist" }, {
      /** Constraint frame in each body's frame. rotationCS = toA^-1 (Ra^-1 Rb) toB. */
      toA, toB,
      rotationCS: () => arr4(c.GetRotationInConstraintSpace()),
      /** Target for body b's frame in body a's frame. The engine clamps it into the limits. */
      setTargetBS(q) { c.SetTargetOrientationBS(Q(q1, q)); },
      setTargetCS(q) { c.SetTargetOrientationCS(Q(q1, q)); },
      targetCS: () => arr4(c.GetTargetOrientationCS()),
      setMotor(swing, twist) {
        motor(c.GetSwingMotorSettings(), swing);
        motor(c.GetTwistMotorSettings(), twist);
      },
      setLimits({ coneAboutPlane, coneAboutNormal, twistMin, twistMax }) {
        c.SetPlaneHalfConeAngle(coneAboutPlane);
        c.SetNormalHalfConeAngle(coneAboutNormal);
        c.SetTwistMinAngle(twistMin);
        c.SetTwistMaxAngle(twistMax);
      },
      /** Torques this step, N m: [twist, swing y, swing z] from the motor, and from the limits. */
      torques(dt) {
        const m = c.GetTotalLambdaMotor();
        return {
          motor: [m.GetX() / dt, m.GetY() / dt, m.GetZ() / dt],
          limit: [c.GetTotalLambdaTwist() / dt, c.GetTotalLambdaSwingY() / dt, c.GetTotalLambdaSwingZ() / dt],
        };
      },
      force(dt) { const l = c.GetTotalLambdaPosition(); return Math.hypot(l.GetX(), l.GetY(), l.GetZ()) / dt; },
    });
  }

  /**
   * Six degrees of freedom, translation locked. def: { a, b, anchorA, anchorB, xA, xB, yA, yB,
   *   rotation: [[min, max] | "fixed" | "free", x3] (about constraint x, y, z),
   *   motors: [{ k, c, cap } | null, x3] }
   * Limits may be lopsided (pyramid swing limits).
   */
  function sixDof(def) {
    const s = new J.SixDOFConstraintSettings();
    const AX = [J.SixDOFConstraintSettings_EAxis_RotationX, J.SixDOFConstraintSettings_EAxis_RotationY, J.SixDOFConstraintSettings_EAxis_RotationZ];
    const TR = [J.SixDOFConstraintSettings_EAxis_TranslationX, J.SixDOFConstraintSettings_EAxis_TranslationY, J.SixDOFConstraintSettings_EAxis_TranslationZ];
    s.mSpace = J.EConstraintSpace_WorldSpace;
    s.mPosition1 = V(r1, toWorld(def.a, def.anchorA));
    s.mPosition2 = V(r2, toWorld(def.b, def.anchorB));
    s.mAxisX1 = V(v1, dirWorld(def.a, def.xA));
    s.mAxisX2 = V(v2, dirWorld(def.b, def.xB));
    s.mAxisY1 = V(v3, dirWorld(def.a, def.yA));
    s.mAxisY2 = V(v4, dirWorld(def.b, def.yB));
    s.mSwingType = J.ESwingType_Pyramid;
    for (const t of TR) s.MakeFixedAxis(t);
    def.rotation.forEach((r, i) => {
      if (r === "fixed") s.MakeFixedAxis(AX[i]);
      else if (r === "free") s.MakeFreeAxis(AX[i]);
      else s.SetLimitedAxis(AX[i], r[0], r[1]);
    });
    (def.motors || []).forEach((m, i) => {
      if (!m) return;
      const ms = s.get_mMotorSettings(AX[i]);
      motor(ms, m);
    });
    const c = J.castObject(s.Create(def.a._body, def.b._body), J.SixDOFConstraint);
    J.destroy(s);
    (def.motors || []).forEach((m, i) => { if (m) c.SetMotorState(AX[i], J.EMotorState_Position); });
    c.SetTargetOrientationCS(Q(q1, [0, 0, 0, 1]));
    return wrapJoint(c, { ...def, type: "sixDof" }, {
      rotationCS: () => arr4(c.GetRotationInConstraintSpace()),
      setMotor(i, m) {
        if (!m) { c.SetMotorState(AX[i], J.EMotorState_Off); return; }
        motor(c.GetMotorSettings(AX[i]), m);
        c.SetMotorState(AX[i], J.EMotorState_Position);
      },
      setRotationLimits(min, max) { c.SetRotationLimits(V(v1, min), V(v2, max)); },
      torques(dt) {
        const m = c.GetTotalLambdaMotorRotation();
        const mt = [m.GetX() / dt, m.GetY() / dt, m.GetZ() / dt];
        const l = c.GetTotalLambdaRotation();
        return { motor: mt, limit: [l.GetX() / dt, l.GetY() / dt, l.GetZ() / dt] };
      },
      force(dt) { const l = c.GetTotalLambdaPosition(); return Math.hypot(l.GetX(), l.GetY(), l.GetZ()) / dt; },
    });
  }

  // -------------------------------------------------------------- contacts
  // Contacts of the last step, as plain records. `onContact` (if set) is also
  // called for each new contact, inside the step.
  let contacts = [];
  let recordContacts = false;
  let onContactAdded = null;
  const listener = new J.ContactListenerJS();
  const record = (b1, b2, manifoldPtr, added) => {
    if (!recordContacts && !(added && onContactAdded)) return;
    const body1 = J.wrapPointer(b1, J.Body), body2 = J.wrapPointer(b2, J.Body);
    const m = J.wrapPointer(manifoldPtr, J.ContactManifold);
    const a = bodies[body1.GetUserData()], b = bodies[body2.GetUserData()];
    const normal = arr3(m.mWorldSpaceNormal);
    const n = m.mRelativeContactPointsOn1.size();
    for (let i = 0; i < n; i++) {
      const c = { a, b, point: arr3(m.GetWorldSpaceContactPointOn1(i)), normal, depth: m.mPenetrationDepth, added };
      if (recordContacts) contacts.push(c);
      if (added && onContactAdded && i === 0) onContactAdded(c);
    }
  };
  listener.OnContactValidate = () => J.ValidateResult_AcceptAllContactsForThisBodyPair;
  listener.OnContactAdded = (b1, b2, manifold) => record(b1, b2, manifold, true);
  listener.OnContactPersisted = (b1, b2, manifold) => record(b1, b2, manifold, false);
  listener.OnContactRemoved = () => {};
  system.SetContactListener(listener);

  // ------------------------------------------------------------------ step
  function step(dt) {
    contacts = [];
    jolt.Step(dt, 1);
  }

  // ----------------------------------------------------------------- state
  /** Everything the engine holds (bodies, contacts, constraint impulses). Free it with freeState. */
  function saveState() {
    const rec = new J.StateRecorderImpl();
    system.SaveState(rec);
    const token = { _rec: rec };
    states.add(token);
    return token;
  }
  function restoreState(token) {
    if (!states.has(token)) throw new Error("unknown or freed engine state");
    token._rec.Rewind();
    if (!system.RestoreState(token._rec)) throw new Error("Jolt RestoreState failed");
  }
  function freeState(token) {
    if (states.delete(token)) J.destroy(token._rec);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    for (const token of states) J.destroy(token._rec);
    states.clear();
    for (const j of joints) system.RemoveConstraint(j._constraint);
    for (const b of bodies) { bi.RemoveBody(b._id); bi.DestroyBody(b._id); }
    J.destroy(jolt);
    for (const o of owned) J.destroy(o);
  }

  return {
    body, heightfield, setCollide, hinge, swingTwist, sixDof, step,
    saveState, restoreState, freeState, destroy,
    bodies, joints,
    contacts: () => contacts,
    recordContacts(on) { recordContacts = on; },
    onContact(fn) { onContactAdded = fn; },
    gravity: [...gravity],
  };
}
