/**
 * Starting list of PU chapters and topics, following the NCERT-based course.
 * Loaded once into an empty database. After that, edit it on the Syllabus page.
 * Format: "Chapter: topic; topic; topic"
 */
type Level = "I PU" | "II PU";
export const syllabus: { subjectId: string; level: Level; chapters: string }[] = [
  { subjectId: "physics", level: "I PU", chapters: `
Units and Measurements: SI units; Significant figures; Errors in measurement; Dimensional analysis
Motion in a Straight Line: Speed and velocity; Acceleration; Equations of motion; Motion graphs; Free fall
Motion in a Plane: Vectors; Projectile motion; Uniform circular motion; Relative velocity
Laws of Motion: Newton's laws; Conservation of momentum; Friction; Circular motion dynamics; Equilibrium of forces
Work, Energy and Power: Work done by a force; Kinetic and potential energy; Conservation of energy; Power; Collisions
System of Particles and Rotational Motion: Centre of mass; Torque and angular momentum; Moment of inertia; Rotational kinematics; Rolling motion
Gravitation: Kepler's laws; Universal law of gravitation; Acceleration due to gravity; Gravitational potential energy; Satellites and escape speed
Mechanical Properties of Solids: Stress and strain; Hooke's law; Elastic moduli; Stress-strain curve
Mechanical Properties of Fluids: Pressure and Pascal's law; Bernoulli's principle; Viscosity; Surface tension
Thermal Properties of Matter: Temperature scales; Thermal expansion; Calorimetry; Heat transfer; Newton's law of cooling
Thermodynamics: Zeroth and first laws; Specific heat capacity; Thermodynamic processes; Second law; Carnot engine
Kinetic Theory: Ideal gas equation; Kinetic theory of gases; Degrees of freedom; Mean free path
Oscillations: Simple harmonic motion; Energy in SHM; Simple pendulum; Spring systems
Waves: Transverse and longitudinal waves; Speed of a wave; Superposition; Standing waves; Beats` },
  { subjectId: "physics", level: "II PU", chapters: `
Electric Charges and Fields: Coulomb's law; Electric field; Electric dipole; Electric flux; Gauss's law
Electrostatic Potential and Capacitance: Electric potential; Equipotential surfaces; Potential energy; Capacitors; Dielectrics
Current Electricity: Ohm's law; Drift velocity; Resistivity; Cells and EMF; Kirchhoff's rules; Wheatstone bridge
Moving Charges and Magnetism: Magnetic force; Biot-Savart law; Ampere's law; Solenoid; Torque on a current loop; Galvanometer
Magnetism and Matter: Bar magnet; Magnetisation; Magnetic properties of materials
Electromagnetic Induction: Magnetic flux; Faraday's law; Lenz's law; Motional EMF; Inductance; AC generator
Alternating Current: AC through R, L and C; Reactance and impedance; LCR resonance; Power in AC circuits; Transformers
Electromagnetic Waves: Displacement current; Nature of electromagnetic waves; Electromagnetic spectrum
Ray Optics and Optical Instruments: Reflection by mirrors; Refraction; Total internal reflection; Lenses; Prism; Optical instruments
Wave Optics: Huygens' principle; Interference; Young's double slit; Diffraction; Polarisation
Dual Nature of Radiation and Matter: Photoelectric effect; Einstein's equation; Photons; De Broglie wavelength
Atoms: Alpha scattering; Bohr model; Hydrogen spectrum; Energy levels
Nuclei: Nuclear size and mass; Binding energy; Radioactivity; Fission and fusion
Semiconductor Electronics: Energy bands; Intrinsic and extrinsic semiconductors; p-n junction; Diode as a rectifier` },
  { subjectId: "chemistry", level: "I PU", chapters: `
Some Basic Concepts of Chemistry: Laws of chemical combination; Mole concept; Empirical and molecular formula; Stoichiometry; Concentration terms
Structure of Atom: Atomic models; Quantum numbers; Electronic configuration; Photoelectric effect; Hydrogen spectrum
Classification of Elements and Periodicity in Properties: Modern periodic law; Electronic configuration and blocks; Atomic and ionic radii; Ionisation enthalpy; Electronegativity
Chemical Bonding and Molecular Structure: Ionic bond; Covalent bond; VSEPR theory; Hybridisation; Molecular orbital theory; Hydrogen bonding
Chemical Thermodynamics: First law; Enthalpy; Hess's law; Entropy; Gibbs energy
Equilibrium: Equilibrium constant; Le Chatelier's principle; Acids and bases; pH and buffers; Solubility product
Redox Reactions: Oxidation number; Balancing redox reactions; Types of redox reactions; Electrode potential
Organic Chemistry: Some Basic Principles and Techniques: IUPAC naming; Isomerism; Electronic effects; Reaction intermediates; Purification and analysis
Hydrocarbons: Alkanes; Alkenes; Alkynes; Aromatic hydrocarbons` },
  { subjectId: "chemistry", level: "II PU", chapters: `
Solutions: Concentration; Raoult's law; Henry's law; Colligative properties; Van't Hoff factor
Electrochemistry: Galvanic cells; Nernst equation; Conductance; Electrolysis; Batteries and corrosion
Chemical Kinetics: Rate of reaction; Order and molecularity; Integrated rate equations; Half-life; Arrhenius equation
The d- and f-Block Elements: Properties of transition elements; Potassium dichromate and permanganate; Lanthanoids; Actinoids
Coordination Compounds: Werner's theory; Naming; Isomerism; Valence bond theory; Crystal field theory
Haloalkanes and Haloarenes: Naming and preparation; SN1 and SN2 reactions; Elimination; Reactions of haloarenes
Alcohols, Phenols and Ethers: Preparation; Reactions of alcohols; Acidity of phenols; Ethers
Aldehydes, Ketones and Carboxylic Acids: Preparation; Nucleophilic addition; Named reactions; Acidity of carboxylic acids
Amines: Preparation; Basicity; Chemical reactions; Diazonium salts
Biomolecules: Carbohydrates; Proteins; Enzymes; Vitamins; Nucleic acids` },
  { subjectId: "mathematics", level: "I PU", chapters: `
Sets: Types of sets; Subsets and intervals; Venn diagrams; Set operations
Relations and Functions: Cartesian product; Relations; Domain and range; Types of functions
Trigonometric Functions: Degree and radian measure; Trigonometric identities; Sum and difference formulas; Graphs
Complex Numbers and Quadratic Equations: Algebra of complex numbers; Modulus and conjugate; Argand plane; Quadratic equations
Linear Inequalities: Inequalities in one variable; Number line solutions
Permutations and Combinations: Counting principle; Factorials; Permutations; Combinations
Binomial Theorem: Expansion; Binomial coefficients
Sequences and Series: Arithmetic progression; Geometric progression; Relation between AM and GM
Straight Lines: Slope; Forms of a line; Angle between lines; Distance of a point from a line
Conic Sections: Circle; Parabola; Ellipse; Hyperbola
Introduction to Three Dimensional Geometry: Coordinates in space; Distance formula
Limits and Derivatives: Limits; Limits of trigonometric functions; Derivatives; Product and quotient rules
Statistics: Mean deviation; Variance; Standard deviation
Probability: Events; Axiomatic approach; Probability of an event` },
  { subjectId: "mathematics", level: "II PU", chapters: `
Relations and Functions: Types of relations; One-one and onto functions; Composition; Invertible functions
Inverse Trigonometric Functions: Domain and range; Principal values; Properties
Matrices: Types of matrices; Matrix operations; Transpose; Symmetric matrices; Inverse
Determinants: Evaluation; Area of a triangle; Minors and cofactors; Adjoint and inverse; Systems of equations
Continuity and Differentiability: Continuity; Chain rule; Implicit functions; Logarithmic differentiation; Parametric forms; Second derivatives
Application of Derivatives: Rate of change; Increasing and decreasing functions; Maxima and minima
Integrals: Indefinite integrals; Substitution; Partial fractions; Integration by parts; Definite integrals
Application of Integrals: Area under curves
Differential Equations: Order and degree; Separable equations; Homogeneous equations; Linear equations
Vector Algebra: Types of vectors; Scalar product; Vector product; Projection
Three Dimensional Geometry: Direction cosines and ratios; Equation of a line; Angle between lines; Shortest distance
Linear Programming: Formulation; Feasible region; Corner point method
Probability: Conditional probability; Multiplication theorem; Independent events; Bayes' theorem` },
  { subjectId: "biology", level: "I PU", chapters: `
The Living World: Diversity; Nomenclature; Taxonomic categories
Biological Classification: Monera; Protista; Fungi; Viruses and lichens
Plant Kingdom: Algae; Bryophytes; Pteridophytes; Gymnosperms; Angiosperms
Animal Kingdom: Basis of classification; Non-chordates; Chordates
Morphology of Flowering Plants: Root, stem and leaf; Inflorescence and flower; Fruit and seed; Plant families
Anatomy of Flowering Plants: Tissue systems; Dicot and monocot anatomy
Structural Organisation in Animals: Animal tissues; Frog
Cell: The Unit of Life: Cell theory; Prokaryotic cells; Eukaryotic organelles; Nucleus
Biomolecules: Proteins; Carbohydrates; Nucleic acids; Enzymes
Cell Cycle and Cell Division: Cell cycle phases; Mitosis; Meiosis
Photosynthesis in Higher Plants: Pigments; Light reaction; Calvin cycle; C4 pathway; Limiting factors
Respiration in Plants: Glycolysis; Fermentation; Krebs cycle; Electron transport
Plant Growth and Development: Growth phases; Differentiation; Plant growth regulators
Breathing and Exchange of Gases: Respiratory system; Mechanism of breathing; Transport of gases; Disorders
Body Fluids and Circulation: Blood; Blood groups; Heart and cardiac cycle; ECG; Disorders
Excretory Products and their Elimination: Kidney structure; Urine formation; Regulation; Disorders
Locomotion and Movement: Muscle contraction; Skeletal system; Joints; Disorders
Neural Control and Coordination: Neuron; Nerve impulse; Synapse; Brain
Chemical Coordination and Integration: Endocrine glands; Hormone action; Disorders` },
  { subjectId: "biology", level: "II PU", chapters: `
Sexual Reproduction in Flowering Plants: Flower structure; Pollination; Double fertilisation; Seed and fruit; Apomixis
Human Reproduction: Reproductive systems; Gametogenesis; Menstrual cycle; Fertilisation and implantation; Pregnancy
Reproductive Health: Contraception; Sexually transmitted infections; Infertility
Principles of Inheritance and Variation: Mendel's laws; Incomplete dominance; Linkage; Sex determination; Genetic disorders
Molecular Basis of Inheritance: DNA structure; Replication; Transcription; Genetic code; Translation; Gene regulation; Human genome
Evolution: Origin of life; Evidence for evolution; Natural selection; Hardy-Weinberg principle; Human evolution
Human Health and Disease: Common diseases; Immunity; AIDS; Cancer; Drugs and alcohol
Microbes in Human Welfare: Household products; Industrial products; Sewage treatment; Biocontrol and biofertilisers
Biotechnology: Principles and Processes: Genetic engineering; Restriction enzymes; Cloning vectors; PCR; Bioreactors
Biotechnology and its Applications: Agriculture; Medicine; Transgenic animals; Ethical issues
Organisms and Populations: Population attributes; Population growth; Population interactions
Ecosystem: Productivity; Decomposition; Energy flow; Ecological pyramids
Biodiversity and Conservation: Levels of biodiversity; Loss of biodiversity; Conservation` },
];

/** Starting point only: it follows the subject, not the official chapter list of each exam. */
export const examsBySubject: Record<string, string[]> = {
  physics: ["kcet", "neet", "jee-main"],
  chemistry: ["kcet", "neet", "jee-main"],
  mathematics: ["kcet", "jee-main"],
  biology: ["kcet", "neet"],
};
