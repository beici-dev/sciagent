// Build the catalog from each package's own published metadata rather than from a hand-written
// list. A version copied by hand goes stale silently; the version PyPI reports cannot.
//
// Usage: node catalog/build.mjs [--out catalog.json]
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// Domain -> packages. The list is the editorial part; everything else is taken from the registry.
const DOMAINS = {
  geo: ['obspy', 'gemgis', 'pygmt', 'rasterio', 'geopandas', 'shapely', 'pyproj', 'fiona',
        'xarray', 'rioxarray', 'cartopy', 'folium', 'pykrige', 'gdal', 'laspy', 'geopy',
        'netcdf4', 'h5py', 'pyvista', 'vtk', 'whitebox', 'richdem', 'pysheds', 'hydrofunctions',
        'metpy', 'wrf-python', 'salem', 'regionmask', 'geocube', 'elevation'],
  chem: ['rdkit', 'openbabel', 'ase', 'pymatgen', 'mdanalysis', 'openmm', 'cclib', 'pyscf',
         'chemfiles', 'prody', 'biopython', 'openff-toolkit', 'mdtraj', 'nglview', 'pymol-open-source',
         'periodictable', 'mendeleev', 'pybel', 'pyscf', 'gromacs', 'lammps'],
  bio: ['biopython', 'scanpy', 'anndata', 'pysam', 'pyfaidx', 'gseapy', 'pydeseq2', 'gffutils',
        'biotite', 'scikit-bio', 'ete3', 'dendropy', 'pyranges', 'pybigwig', 'deeptools',
        'snakemake', 'nextflow', 'multiqc', 'pydantic', 'cyvcf2', 'pyensembl', 'genomepy'],
  physics: ['astropy', 'numpy', 'scipy', 'sympy', 'qutip', 'openmm', 'pint', 'uncertainties',
            'lmfit', 'emcee', 'corner', 'numba', 'jax', 'hepunits', 'particle', 'uproot',
            'awkward', 'vector', 'hist', 'pyhf', 'iminuit', 'zfit', 'plasmapy'],
  astro: ['astropy', 'astroquery', 'sunpy', 'healpy', 'astropy-healpix', 'pyephem', 'skyfield',
          'photutils', 'specutils', 'reproject', 'ccdproc', 'astroplan', 'galpy', 'poliastro',
          'exoplanet', 'lightkurve', 'spiceypy', 'pyvo', 'astroalign', 'sep'],
  math: ['sympy', 'networkx', 'statsmodels', 'pymc', 'arviz', 'scikit-learn', 'cvxpy', 'pulp',
         'ortools', 'mpmath', 'gmpy2', 'numba', 'numexpr', 'sparse', 'z3-solver', 'sage',
         'pygmo', 'deap', 'nevergrad', 'optuna'],
  ai: ['torch', 'tensorflow', 'jax', 'transformers', 'datasets', 'accelerate', 'scikit-learn',
       'xgboost', 'lightgbm', 'catboost', 'optuna', 'mlflow', 'wandb', 'onnx', 'onnxruntime',
       'sentence-transformers', 'langchain', 'openai', 'anthropic', 'vllm', 'peft', 'trl',
       'shap', 'lime', 'captum', 'imodels', 'mlxtend', 'yellowbrick', 'feature-engine'],
  med: ['nibabel', 'nilearn', 'mne', 'dipy', 'SimpleITK', 'pydicom', 'monai', 'lifelines',
        'scikit-image', 'pandas', 'statsmodels', 'pingouin', 'lifelines', 'medpy', 'tensorly'],
  eng: ['pint', 'coolprop', 'fluids', 'cantera', 'pyomo', 'pandapower', 'pvlib', 'windrose',
        'trimesh', 'pyvista', 'meshio', 'gmsh', 'fenics', 'prefect', 'pyfmi', 'control',
        'scikit-fem', 'pycalculix', 'openturns', 'chaospy'],
  social: ['statsmodels', 'linearmodels', 'pingouin', 'pymc', 'networkx', 'nltk', 'spacy',
           'gensim', 'textblob', 'vaderSentiment', 'pyreadstat', 'empiricaldist', 'socnet'],
  text: ['nltk', 'spacy', 'gensim', 'torchtext', 'sentence-transformers', 'jieba', 'polyglot',
         'stanza', 'flair', 'textdistance', 'rapidfuzz'],
  general: ['numpy', 'scipy', 'pandas', 'polars', 'pyarrow', 'duckdb', 'dask', 'pyspark',
            'matplotlib', 'plotly', 'bokeh', 'altair', 'seaborn', 'jupyterlab', 'papermill',
            'pytest', 'hypothesis', 'pydantic', 'typer', 'rich', 'tqdm', 'micromamba'],
};

async function fetchMeta(name) {
  const res = await fetch(`https://pypi.org/pypi/${encodeURIComponent(name)}/json`, {
    headers: { 'user-agent': 'sciagent-catalog/1.0' },
  });
  if (!res.ok) return null;
  const j = await res.json();
  const info = j.info || {};
  return {
    name: info.name,
    version: info.version,
    summary: (info.summary || '').trim(),
    home: info.home_page || info.project_urls?.Homepage || null,
    requiresPython: info.requires_python || null,
    licence: info.license || null,
  };
}

async function main() {
  const out = { generatedAt: new Date().toISOString(), source: 'pypi.org', domains: {} };
  const seen = new Map();
  let ok = 0, missing = 0;

  for (const [domain, names] of Object.entries(DOMAINS)) {
    out.domains[domain] = [];
    for (const name of [...new Set(names)]) {
      const meta = await fetchMeta(name);
      if (!meta) { missing++; continue; }
      ok++;
      const entry = { domain, ...meta };
      if (!seen.has(meta.name)) {
        seen.set(meta.name, entry);
        out.domains[domain].push(entry);
      }
    }
    process.stdout.write(`${domain}: ${out.domains[domain].length}\n`);
  }

  out.totalUnique = seen.size;
  const outPath = path.join(HERE, 'catalog.json');
  writeFileSync(outPath, JSON.stringify(out, null, 1), 'utf8');
  console.log(`\n${ok} lookups, ${missing} not found on PyPI, ${seen.size} unique packages`);
  console.log(`-> ${outPath}`);
}

main().catch((e) => { console.error(e); process.exit(1); });