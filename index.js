import { promises as fs } from "fs";
import path from "path";
import gdal from "gdal-async";

// NDVI Calculator
async function calculateNDVI(band4Path, band5Path, outputPath) {
  const red_ds = await gdal.openAsync(band4Path);
  const nir_ds = await gdal.openAsync(band5Path);

  const redBand = await red_ds.bands.getAsync(1);
  const nirBand = await nir_ds.bands.getAsync(1);

  const width = red_ds.rasterSize.x;
  const height = red_ds.rasterSize.y;

  const redData = await redBand.pixels.readAsync(0, 0, width, height);
  const nirData = await nirBand.pixels.readAsync(0, 0, width, height);

  const ndviData = new Float32Array(width * height);
  for (let i = 0; i < ndviData.length; i++) {
    const nir = nirData[i];
    const red = redData[i];
    const sum = nir + red;

    if (sum === 0 || (nir === 0 && red === 0)) {
      ndviData[i] = -9999; // nodata value
    } else {
      ndviData[i] = (nir - red) / sum;
    }
  }

  // Create a new gtiff
  const driver = gdal.drivers.get("GTiff");
  const output_ds = await gdal.openAsync(
    outputPath,
    "w",
    "GTiff",
    width,
    height,
    1,
    gdal.GDT_Float32
  );

  output_ds.geoTransform = red_ds.geoTransform;
  output_ds.srs = red_ds.srs;

  const outBand = await output_ds.bands.getAsync(1);
  await outBand.pixels.writeAsync(0, 0, width, height, ndviData);
  outBand.noDataValue = -9999;

  await output_ds.flushAsync();

  await red_ds.close();
  await nir_ds.close();
  await output_ds.close();

  console.log(`NDVI saved to: ${outputPath}`);
}

function extractYear(filename) {
    // LC08_L2TP_123045_20150622_...
    const match = filename.match(/(\d{4})\d{4}/);
    return match ? match[1] : null;
}

async function processLandsatFiles(inputDir, outputDir) {
    const files = await fs.readdir(inputDir);
    
    // Группировать файлы
    const scenes = {};
    
    for (const file of files) {
        if (file.endsWith('.tif') || file.endsWith('.TIF')) {
            // Извлечь идентификатор сцены
            const sceneId = file.substring(0, file.lastIndexOf('_B'));
            
            if (!scenes[sceneId]) {
                scenes[sceneId] = {};
            }
            
            if (file.includes('_B4.')) {
                scenes[sceneId].band4 = path.join(inputDir, file);
            } else if (file.includes('_B5.')) {
                scenes[sceneId].band5 = path.join(inputDir, file);
            }
            
            // Извлечь год
            const year = extractYear(file);
            if (year) {
                scenes[sceneId].year = year;
            }
        }
    }
    
    // Обработать каждую сцену
    for (const [sceneId, data] of Object.entries(scenes)) {
        if (data.band4 && data.band5 && data.year) {
            // Создать папку для года
            const yearDir = path.join(outputDir, data.year);
            await fs.mkdir(yearDir, { recursive: true });
            
            // Путь для выходного файла
            const outputPath = path.join(yearDir, `${sceneId}_NDVI.tif`);
            
            try {
                await calculateNDVI(data.band4, data.band5, outputPath);
            } catch (error) {
                console.error(`Error processing ${sceneId}:`, error);
            }
        } else {
            console.warn(`Incomplete data for scene: ${sceneId}`);
        }
    }
}

const inputDirectory = './input_data';
const outputDirectory = './output_data';

processLandsatFiles(inputDirectory, outputDirectory)
    .then(() => console.log('Processing complete!'))
    .catch(err => console.error('Error:', err));