"""Photo-referenced curtain model builder (Blender bpy 5.2.x).

Builds a static, rotatable GLB of a pair of eyelet curtains on a rod:
pleated cloth with real thickness, woven colour/normal texture, hem and
side seams as raised stitching, brass eyelets, rod and ball finials.

The fabric colour is sampled from a reference photo (median of a crop you
choose). Folds, size and hardware are parameters, not recognised from the
photo -- the photo only supplies colour; everything not visible is modelled.

Usage:
  PYTHONPATH=<dir with bpy> python3 build_curtain_glb.py --out <dir> \
      [--photo img.png --crop 0.30,0.25,0.45,0.70] [--width 2.4] [--height 2.24] \
      [--folds 5.35] [--rod-color 0.39,0.234,0.109] [--name curtain] [--preview]
"""
import argparse
import bpy, math, sys, os, tempfile
import numpy as np
from PIL import Image
from pathlib import Path
from mathutils import Vector, Matrix
from math import sin, cos, pi, exp
ap=argparse.ArgumentParser()
ap.add_argument('--out',required=True)
ap.add_argument('--photo');ap.add_argument('--crop',default='0.3,0.25,0.45,0.7')
ap.add_argument('--width',type=float,default=2.434);ap.add_argument('--height',type=float,default=2.236)
ap.add_argument('--folds',type=float,default=5.35)
ap.add_argument('--rod-color',default='0.39,0.234,0.109')
ap.add_argument('--lite',action='store_true',help='Export a smaller model for the mini program')
ap.add_argument('--name',default='curtain');ap.add_argument('--preview',action='store_true')
args=ap.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else sys.argv[1:])
out=Path(args.out);out.mkdir(parents=True,exist_ok=True)
def sample_color(photo,crop):
    """Median sRGB of a fractional crop (x0,y0,x1,y1) of the photo."""
    im=Image.open(photo).convert('RGB');w,h=im.size
    x0,y0,x1,y1=[float(c) for c in crop.split(',')]
    a=np.asarray(im.crop((int(x0*w),int(y0*h),int(x1*w),int(y1*h)))).reshape(-1,3)
    return [int(c) for c in np.median(a,axis=0)]
BASE=sample_color(args.photo,args.crop) if args.photo else [196,178,151]
ROD=tuple(float(c) for c in args.rod_color.split(','))
print('fabric sRGB',BASE)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
rng=np.random.default_rng(1721)
def mat(name,color,rough,metal=0):
    m=bpy.data.materials.new(name); m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*color,1)
    p.inputs['Roughness'].default_value=rough
    p.inputs['Metallic'].default_value=metal
    return m,p
fabric,p=mat('Woven cloth',tuple((c/255)**2.2 for c in BASE),.88)
p.inputs['Sheen Weight'].default_value=0 if args.lite else .22
if not args.lite:
    n=1024
    Y,X=np.mgrid[:n,:n]
    warp=np.cos(2*pi*X/16+.18*np.sin(2*pi*Y/128))
    weft=np.cos(2*pi*Y/16+.15*np.sin(2*pi*X/128))
    altern=np.cos(pi*(np.floor(X/16)+np.floor(Y/16)))
    fib=.44*warp*(1+.52*altern)+.40*weft*(1-.51*altern)+rng.normal(0,.07,(n,n))
    slub=.30*np.sin(2*pi*X/128)*np.sin(2*pi*Y/512)+.2*np.sin(2*pi*X/64+.6*np.sin(2*pi*Y/512))
    pix=np.clip(np.array(BASE)+((fib*11+slub*19)[...,None]),0,255).astype('uint8')
    gy,gx=np.gradient(fib)
    norm=np.stack([-gx*.70,gy*.70,np.ones_like(gx)],axis=-1)
    norm/=np.linalg.norm(norm,axis=-1,keepdims=True)
    nt=fabric.node_tree
    for name,data,colorspace in [('Flax color',pix,'sRGB'),('Flax normal',((norm*.5+.5)*255).astype('uint8'),'Non-Color')]:
        f=Path(tempfile.gettempdir())/('curtain-'+name+'.png')
        Image.fromarray(data).save(f)
        img=bpy.data.images.load(str(f)); img.name=name; img.colorspace_settings.name=colorspace; img.pack()
        node=nt.nodes.new('ShaderNodeTexImage');node.image=img
        if colorspace=='sRGB':nt.links.new(node.outputs['Color'],p.inputs['Base Color'])
        else:
            nm=nt.nodes.new('ShaderNodeNormalMap');nm.inputs['Strength'].default_value=.32
            nt.links.new(node.outputs['Color'],nm.inputs['Color']);nt.links.new(nm.outputs[0],p.inputs['Normal'])
thread,_=mat('Tonal edge stitching',(.38,.28,.19),.93)
track,_=mat('Rod metal',ROD,.31,.74)
clip,_=mat('Dark bronze slider',(.12,.095,.074),.43,.62)
floor,_=mat('Warm white studio',(.81,.795,.765),.76)
def mesh(name,verts,faces,m,uv=None):
    me=bpy.data.meshes.new(name);me.from_pydata(verts,[],faces);me.update()
    o=bpy.data.objects.new(name,me);scene.collection.objects.link(o);o.data.materials.append(m)
    for f in me.polygons:f.use_smooth=True
    if uv is not None:
        uv_l=me.uv_layers.new()
        for l in me.loops:uv_l.data[l.index].uv=uv[l.vertex_index]
    return o
def box(name,loc,size,m,r):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
    o=bpy.context.object;o.name=name;o.dimensions=size
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    o.data.materials.append(m)
    if r:
        b=o.modifiers.new('Rounded hardware edges','BEVEL');b.width=r;b.segments=4
        o.modifiers.new('Weighted face normals','WEIGHTED_NORMAL')
    return o
def shape(u,v,side):
    w=2*pi*(args.folds*u+.13*sin(2*pi*u+.19*side)+.045*sin(6*pi*u+1.3*side)+(.064+.012*side)*v+.037*sin(2*pi*v+3*u))
    x=side*(.302-.052*v+(.73+.086*v)*u+.017*sin(3.6*v+3*u+.5*side)*v+.008*sin(w)*v)
    z=(.047+.034*v+.012*sin(4.3*u+1.4*side))*sin(w)+.010*sin(2*w+.5+v)+.009*sin(3*w-1)*(1-v)**4+.017*sin(5.4*u+2.9*v+side)*v
    z+=.006*sin(18*pi*u-6*v+.6*side)*(v**5+(1-v)**6)
    # Seam allowances shape the lower and side edges, rather than painting lines on them.
    z+=.0025*exp(-((v-.979)*155)**2)+.0021*(exp(-((u-.012)*210)**2)+exp(-((u-.988)*210)**2))
    y=2.277-2.236*v+.012*cos(w+.45)*(1-v)**7+.014*cos(w-.7)*v**8+.009*sin(5*u+side)*v**4
    return x,y,z
def normal(u,v,s):
    du=Vector(shape(u+.0001,v,s))-Vector(shape(u-.0001,v,s))
    dv=Vector(shape(u,v+.0001,s))-Vector(shape(u,v-.0001,s))
    return (du.cross(dv)*-s).normalized()
def line(name,points,r,m):
    cv=bpy.data.curves.new(name,'CURVE');cv.dimensions='3D';cv.bevel_depth=r;cv.bevel_resolution=1
    sp=cv.splines.new('POLY');sp.points.add(len(points)-1)
    for p,co in zip(sp.points,points):p.co=(*co,1)
    o=bpy.data.objects.new(name,cv);scene.collection.objects.link(o);o.data.materials.append(m)
    bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o
    bpy.ops.object.convert(target='MESH')
    return bpy.context.object
product=[]
for side,tag in [(-1,'L'),(1,'R')]:
    us=np.linspace(0,1,121 if args.lite else 281)
    vs=np.r_[np.linspace(0,.044,18 if args.lite else 66,endpoint=False),np.linspace(.044,1,16 if args.lite else 115)]
    rod_y=2.224
    gv=.024
    g=[]
    for lo,hi in zip(us[:-1],us[1:]):
        if shape(lo,gv,side)[2]*shape(hi,gv,side)[2]>=0:continue
        left,right=lo,hi
        for _ in range(16):
            mid=(left+right)/2
            if shape(left,gv,side)[2]*shape(mid,gv,side)[2]>0:left=mid
            else:right=mid
        u=(left+right)/2
        if .025<u<.976:
            x,y,z=shape(u,gv,side)
            g.append((u,x,z))
    verts=[]; uv=[]
    top=np.array([shape(u,.55,side) for u in us])
    arc=np.r_[0,np.linalg.norm(np.diff(top,axis=0),axis=1).cumsum()]
    for v in vs:
        for i,u in enumerate(us):
            verts.append(shape(u,v,side));uv.append((arc[i]/.105,(1-v)*2.236/.105))
    N=len(us); faces=[]
    for j in range(len(vs)-1):
        for i in range(N-1):
            u=(us[i]+us[i+1])/2; v=(vs[j]+vs[j+1])/2
            if .007<v<.042:
                x,y,z=shape(u,v,side)
                if any(abs(u-uc)<.031 and (x-xc)**2+(z-zc)**2+(y-rod_y)**2<.023**2 for uc,xc,zc in g):
                    continue
            a=j*N+i;quad=(a,a+N,a+N+1,a+1)
            faces.append(quad if side>0 else quad[::-1])
    used=sorted({a for f in faces for a in f})
    remap={a:b for b,a in enumerate(used)}
    body=mesh('Flax drape '+tag,[verts[a] for a in used],
              [tuple(remap[a] for a in f) for f in faces],fabric,None if args.lite else [uv[a] for a in used])
    t=body.modifiers.new('Closed fabric thickness','SOLIDIFY');t.thickness=.0031;t.offset=0
    product.append(body)
    for title,params in ([] if args.lite else [('Hem',[(u,.978) for u in us]),('Inner seam',[(.012,v) for v in vs]),('Outer seam',[(.988,v) for v in vs])]):
        pts=[Vector(shape(u,v,side))+normal(u,v,side)*.00164 for u,v in params]
        product.append(line(f'{tag} {title}',pts,.00060,thread))
    for i,(u,x,z) in enumerate(g):
        norm=normal(u,gv,side)
        bpy.ops.mesh.primitive_torus_add(major_segments=24 if args.lite else 36,minor_segments=8 if args.lite else 12,
            location=(x,rod_y,z),major_radius=.026,minor_radius=.006,
            rotation=norm.to_track_quat('Z','Y').to_euler())
        o=bpy.context.object;o.name=f'{tag} brass eyelet {i+1}';o.data.materials.append(track)
        for f in o.data.polygons:f.use_smooth=True
        product.append(o)
bpy.ops.mesh.primitive_cylinder_add(vertices=72,radius=.012,depth=2.434,
    location=(0,rod_y,0),rotation=(0,pi/2,0))
o=bpy.context.object;o.name='Brass curtain rod';o.data.materials.append(track);product.append(o)
for s in (-1,1):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40,ring_count=24,radius=.034,location=(s*1.222,rod_y,0))
    o=bpy.context.object;o.name=f'Ball finial {s}';o.data.materials.append(track)
    for f in o.data.polygons:f.use_smooth=True
    product.append(o)
bpy.ops.object.select_all(action='DESELECT')
# Scale to the requested size (model is authored at 2.434 m x 2.236 m), then Y-up for glTF.
upright=Matrix.Rotation(pi/2,4,'X')@Matrix.Diagonal((args.width/2.434,args.height/2.236,args.width/2.434,1))
original={o:o.matrix_world.copy() for o in product}
for o in product:
    o.select_set(True)
    o.matrix_world=upright@original[o]
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(filepath=str(out/(args.name+'.glb')),export_format='GLB',use_selection=True,export_apply=True)
if not args.preview: sys.exit(0)
for o in product: o.matrix_world=original[o]
# Lighting and studio are preview props only, not part of the downloadable entity.
box('Studio floor',(0,-.05,0),(200,.1,200),floor,.0)
def area(name,power,loc,target,size,size_y):
    data=bpy.data.lights.new(name,'AREA');data.energy=power;data.shape='RECTANGLE';data.size=size;data.size_y=size_y
    o=bpy.data.objects.new(name,data);scene.collection.objects.link(o)
    o.location=loc;o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
area('Window key',480,(-3.6,3.1,2.7),(0,1.12,0),2.0,3.3)
area('White card',145,(3.1,2.7,2.3),(0,1.35,0),2.5,3.2)
area('Edge softbox',260,(1.2,3.8,-2.1),(0,1.23,0),2.8,2.3)
world=bpy.data.worlds.new('Studio ambient');scene.world=world;world.use_nodes=True;world.node_tree.nodes['Background'].inputs[0].default_value=(.71,.76,.85,1)
world.node_tree.nodes['Background'].inputs[1].default_value=.26
bpy.ops.object.camera_add();cam=bpy.context.object;scene.camera=cam;cam.data.type='ORTHO'
scene.render.engine='CYCLES';scene.cycles.samples=16;scene.cycles.use_denoising=True;scene.cycles.max_bounces=5
scene.render.threads_mode='FIXED';scene.render.threads=min(12,os.cpu_count() or 4)
scene.view_settings.view_transform='AgX'
scene.render.resolution_percentage=100;scene.render.image_settings.file_format='PNG'
def render(name,position,target,scale,w,h):
    cam.location=position
    back=(cam.location-Vector(target)).normalized(); right=Vector((0,1,0)).cross(back).normalized(); up=back.cross(right)
    cam.rotation_euler=Matrix((right,up,back)).transposed().to_euler();cam.data.ortho_scale=scale
    scene.render.resolution_x=w;scene.render.resolution_y=h
    scene.render.filepath=str(out/name);bpy.ops.render.render(write_still=True)
render('front.png',(.0,1.32,8.5),(0,1.14,0),2.78,820,860)
render('angle.png',(3.15,1.91,7.2),(0,1.14,0),2.80,820,860)
