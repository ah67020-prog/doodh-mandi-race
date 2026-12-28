# Pinokio (Hunyuan3D-2-LowVRAM) Upgrade Prompts — Doodh Mazda Race

Whenever you want to upgrade any starter traffic vehicle or Karachi roadside prop with a photoreal AI-generated 3D model from your local **Pinokio → Hunyuan3D-2-LowVRAM**:

1. Generate the `.glb` in Pinokio using the prompt below (or a real Karachi phone photo).
2. Drop the generated `textured_mesh.glb` into `raw_assets/incoming/`.
3. Run the 1-line Blender batch-prep command listed under each asset — it automatically centers, aligns `-Z` forward, grounds `Z = 0`, decimates to mobile-safe triangle budgets, resizes textures to `512px`, and exports Draco-compressed directly into `public/assets/models/`!

---

## Traffic Vehicles (`public/assets/models/traffic/`)

### 1. Honda CD-70 Motorcycle + Rider (`bike_70cc.glb`)
- **Prompt:** `Red Pakistani 70cc Honda CD-70 motorcycle with a rider wearing cream shalwar kameez, chrome exhaust pipe, spoked wheels, clean game-ready 3D model, white studio background, full side 3/4 view`
- **Convert Command:**
  ```powershell
  & "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python blender_scripts/prep_asset.py -- --input raw_assets/incoming/bike.glb --output public/assets/models/traffic/bike_70cc.glb --length 2.0 --tris 3800
  ```

### 2. Karachi Auto-Rickshaw (`rickshaw_karachi.glb`)
- **Prompt:** `Pakistani Karachi 3-wheeler green and yellow auto-rickshaw with black canvas roof canopy, front windshield, colorful rear sticker art, clean game asset, white background`
- **Convert Command:**
  ```powershell
  & "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python blender_scripts/prep_asset.py -- --input raw_assets/incoming/rickshaw.glb --output public/assets/models/traffic/rickshaw_karachi.glb --length 2.7 --tris 4200
  ```

### 3. Suzuki Mehran Hatchback (`car_mehran.glb`)
- **Prompt:** `Classic boxy white Pakistani Suzuki Mehran 1998 hatchback car, black plastic bumpers, simple steel wheels, clean low-poly game asset, white studio background`
- **Convert Command:**
  ```powershell
  & "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python blender_scripts/prep_asset.py -- --input raw_assets/incoming/mehran.glb --output public/assets/models/traffic/car_mehran.glb --length 3.4 --tris 4500
  ```

### 4. Karachi W-11 Mini-Bus (`bus_w11.glb`)
- **Prompt:** `Colorful decorated Pakistani Karachi W-11 mini-bus, red silver and green painted body with ornate gold chamak-patti trim and metal roof luggage rack, clean game-ready 3D model, white background`
- **Convert Command:**
  ```powershell
  & "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python blender_scripts/prep_asset.py -- --input raw_assets/incoming/w11.glb --output public/assets/models/traffic/bus_w11.glb --length 7.2 --tris 6000
  ```

### 5. Pakistani Bedford Cargo Truck (`truck_bedford.glb`)
- **Prompt:** `Ornate Pakistani Bedford jingle cargo truck with tall wooden body, carved golden roof taj crown, colorful red and teal truck art, hanging bumper chains, clean 3D game asset`
- **Convert Command:**
  ```powershell
  & "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python blender_scripts/prep_asset.py -- --input raw_assets/incoming/bedford.glb --output public/assets/models/traffic/truck_bedford.glb --length 7.6 --tris 6500
  ```

---

## Roadside Environment Props (`public/assets/models/props/`)

### 6. Karachi Doodh Dahi Shop (`doodh_shop.glb`)
- **Prompt:** `Pakistani roadside milk shop (Doodh Dahi) storefront with white tiled front, stainless steel counter, large boiling milk karhai, yellow signboard, green fabric awning, and silver milk cans out front`
- **Convert Command:**
  ```powershell
  & "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python blender_scripts/prep_asset.py -- --input raw_assets/incoming/doodh_shop.glb --output public/assets/models/props/doodh_shop.glb --length 6.2 --tris 4500
  ```

### 7. Rural Cattle Colony Dairy Tabela (`dairy_tabela.glb`)
- **Prompt:** `Rural Pakistani dairy farm tabela cattle shed with mud-brick walls, corrugated tin roof, wooden posts, stacked golden hay silage sacks, and dark water buffaloes inside`
- **Convert Command:**
  ```powershell
  & "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python blender_scripts/prep_asset.py -- --input raw_assets/incoming/tabela.glb --output public/assets/models/props/dairy_tabela.glb --length 11.5 --tris 5500
  ```
