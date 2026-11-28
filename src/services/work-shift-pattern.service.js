const { v4: uuidv4 } = require('uuid');
const prisma = require('../config/prisma');
const { paginate, parsePaginationParams } = require('../helpers/pagination.helper');

/**
 * Work Shift Pattern Service (work_shift_pattern / Penugasan Jam Kerja Pegawai)
 */

const RAW_SORT_MAP = {
  id: 'p.id',
  effectiveFrom: 'p.effective_from',
  effective_from: 'p.effective_from',
  effectiveUntil: 'p.effective_until',
  effective_until: 'p.effective_until',
  createdAt: 'p.created_at',
  created_at: 'p.created_at',
  updatedAt: 'p.updated_at',
  updated_at: 'p.updated_at',
  personName: 'per.name',
  shiftName: 's.name',
  institutionName: 'i.name',
};

const selectWorkShiftPatternDTOQuery = `
  SELECT 
    p.id, p.effective_from AS effectiveFrom, p.effective_until AS effectiveUntil,
    p.created_by AS createdBy, p.created_at AS createdAt, 
    p.updated_by AS updatedBy, p.updated_at AS updatedAt, p.deleted_at AS deletedAt, 
    p.is_deleted AS isDeleted,
    p.person_id AS personId, per.nip AS personNip, per.name AS personName, per.institution_id AS institutionId,
    i.name AS institutionName,
    p.shift_id AS shiftId, s.code AS shiftCode, s.name AS shiftName
  FROM work_shift_pattern p
  LEFT JOIN m_person per ON p.person_id = per.id
  LEFT JOIN m_institution i ON per.institution_id = i.id
  LEFT JOIN work_shift s ON p.shift_id = s.id
`;

const parseBoolean = (val, defaultVal = false) => {
  if (val === null || val === undefined) return defaultVal;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (typeof val === 'string') return val === 'true' || val === '1';
  return Boolean(val);
};

const queryWorkShiftPatterns = async (params = {}, { latestOnly = false } = {}) => {
  const { pageNumber, pageSize, skip } = parsePaginationParams(params);
  const keyword = typeof (params.q ?? params.search) === 'string'
    ? (params.q ?? params.search).trim()
    : (params.q ?? params.search ?? null);
  const personId = params.personId ?? params.person_id ?? null;
  const shiftId = params.shiftId ?? params.shift_id ?? null;
  const institutionId = params.institutionId ?? params.institution_id ?? null;
  const ignorePaging = parseBoolean(params.ignorePaging, false);

  const sortBy = RAW_SORT_MAP[params.sortBy] ?? 'p.created_at';
  const sortType = String(params.sortType || '').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const conditions = ['p.is_deleted = 0'];
  const values = [];

  if (latestOnly) {
    conditions.push('per.is_deleted = 0');
    conditions.push(`p.id = (
      SELECT p2.id
      FROM work_shift_pattern p2
      WHERE p2.person_id = p.person_id AND p2.is_deleted = 0
      ORDER BY p2.effective_from DESC, p2.created_at DESC, p2.id DESC
      LIMIT 1
    )`);
  }

  if (institutionId) {
    conditions.push('per.institution_id = ?');
    values.push(Number(institutionId));
  }

  if (personId) {
    conditions.push('p.person_id = ?');
    values.push(Number(personId));
  }

  if (shiftId) {
    conditions.push('p.shift_id = ?');
    values.push(String(shiftId));
  }

  if (keyword) {
    const likePattern = `%${keyword}%`;
    conditions.push('(per.nip LIKE ? OR per.name LIKE ? OR s.code LIKE ? OR s.name LIKE ? OR i.name LIKE ?)');
    values.push(likePattern, likePattern, likePattern, likePattern, likePattern);
  }

  const whereSql = conditions.join(' AND ');

  // Build lean count query with only the joins actually needed by active filters
  let countFromSql = 'FROM work_shift_pattern p';
  if (keyword) {
    countFromSql += `
      ${latestOnly || institutionId ? 'INNER' : 'LEFT'} JOIN m_person per ON p.person_id = per.id
      LEFT JOIN m_institution i ON per.institution_id = i.id
      LEFT JOIN work_shift s ON p.shift_id = s.id
    `;
  } else if (latestOnly || institutionId) {
    countFromSql += ' INNER JOIN m_person per ON p.person_id = per.id';
  }

  const countSql = `SELECT COUNT(*) AS total ${countFromSql} WHERE ${whereSql}`;

  const dataQueryBase = latestOnly || institutionId
    ? selectWorkShiftPatternDTOQuery.replace(
        'LEFT JOIN m_person per ON p.person_id = per.id',
        'INNER JOIN m_person per ON p.person_id = per.id'
      )
    : selectWorkShiftPatternDTOQuery;

  let dataSql = `
    ${dataQueryBase}
    WHERE ${whereSql}
    ORDER BY ${sortBy} ${sortType}, p.created_at DESC, p.id DESC
  `;

  if (ignorePaging) {
    const items = await prisma.$queryRawUnsafe(dataSql, ...values);
    const total = items.length;
    return paginate(items, total, pageNumber, total || 1);
  }

  dataSql += ' LIMIT ? OFFSET ?';
  const [countResult, items] = await Promise.all([
    prisma.$queryRawUnsafe(countSql, ...values),
    prisma.$queryRawUnsafe(dataSql, ...values, pageSize, skip),
  ]);
  const total = Number(countResult[0]?.total ?? 0);

  return paginate(items, total, pageNumber, pageSize);
};

const resolveAll = async (params = {}) => queryWorkShiftPatterns(params, { latestOnly: false });

const resolveLatestPerPerson = async (params = {}) => queryWorkShiftPatterns(params, { latestOnly: true });

const getAll = async (params = {}) => {
  const personId = params.personId ?? params.person_id ?? null;
  const shiftId = params.shiftId ?? params.shift_id ?? null;
  const institutionId = params.institutionId ?? params.institution_id ?? null;

  const conditions = ['p.is_deleted = 0'];
  const values = [];

  if (institutionId) {
    conditions.push('per.institution_id = ?');
    values.push(Number(institutionId));
  }

  if (personId) {
    conditions.push('p.person_id = ?');
    values.push(Number(personId));
  }

  if (shiftId) {
    conditions.push('p.shift_id = ?');
    values.push(String(shiftId));
  }

  const whereSql = conditions.join(' AND ');
  const dataSql = `
    ${selectWorkShiftPatternDTOQuery}
    WHERE ${whereSql}

    ORDER BY p.effective_from DESC
  `;

  return prisma.$queryRawUnsafe(dataSql, ...values);
};

const resolveById = async (id) => {
  const dataSql = `
    ${selectWorkShiftPatternDTOQuery}
    WHERE p.id = ? AND p.is_deleted = 0
  `;
  const result = await prisma.$queryRawUnsafe(dataSql, String(id));
  if (!result || !result.length) {
    throw { status: 404, message: 'Penugasan Jam Kerja tidak ditemukan' };
  }
  return result[0];
};

const parseDate = (val) => {
  if (!val) return null;
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
};

const create = async (data, user = null) => {
  const now = new Date();
  const userId = user?.id ?? null;

  if (Array.isArray(data.items) && data.items.length > 0) {
    const effectiveFromVal = data.effectiveFrom ?? data.effective_from;
    const effectiveUntilVal = data.effectiveUntil ?? data.effective_until;

    const createManyData = data.items.map((item) => ({
      id: uuidv4(),
      personId: Number(item.personId ?? item.person_id),
      shiftId: String(item.shiftId ?? item.shift_id),
      effectiveFrom: parseDate(item.effectiveFrom ?? item.effective_from ?? effectiveFromVal) || now,
      effectiveUntil: parseDate(item.effectiveUntil ?? item.effective_until ?? effectiveUntilVal),
      createdAt: now,
      createdBy: userId,
    }));

    await prisma.workShiftPattern.createMany({
      data: createManyData,
    });

    return { count: createManyData.length };
  }

  const personIdsList = Array.isArray(data.personIds ?? data.person_ids)
    ? (data.personIds ?? data.person_ids)
    : (data.personId ?? data.person_id ? [data.personId ?? data.person_id] : []);

  const shiftIdsList = Array.isArray(data.shiftIds ?? data.shift_ids)
    ? (data.shiftIds ?? data.shift_ids)
    : (data.shiftId ?? data.shift_id ? [data.shiftId ?? data.shift_id] : []);

  // Bulk creation if multiple persons or multiple shifts are provided
  if (personIdsList.length > 0 && shiftIdsList.length > 0 && (personIdsList.length > 1 || shiftIdsList.length > 1)) {
    const effectiveFromVal = data.effectiveFrom ?? data.effective_from;
    const effectiveUntilVal = data.effectiveUntil ?? data.effective_until;

    const createManyData = [];
    for (const pId of personIdsList) {
      for (const sId of shiftIdsList) {
        createManyData.push({
          id: uuidv4(),
          personId: Number(pId),
          shiftId: String(sId),
          effectiveFrom: parseDate(effectiveFromVal) || now,
          effectiveUntil: parseDate(effectiveUntilVal),
          createdAt: now,
          createdBy: userId,
        });
      }
    }

    await prisma.workShiftPattern.createMany({
      data: createManyData,
    });

    return { count: createManyData.length };
  }

  // Single creation
  const id = uuidv4();
  const singlePersonId = personIdsList[0] ?? data.personId ?? data.person_id;
  const singleShiftId = shiftIdsList[0] ?? data.shiftId ?? data.shift_id;
  const effectiveFromVal = data.effectiveFrom ?? data.effective_from;
  const effectiveUntilVal = data.effectiveUntil ?? data.effective_until;

  await prisma.workShiftPattern.create({
    data: {
      id: id,
      personId: Number(singlePersonId),
      shiftId: String(singleShiftId),
      effectiveFrom: parseDate(effectiveFromVal) || now,
      effectiveUntil: parseDate(effectiveUntilVal),
      createdAt: now,
      createdBy: userId,
    },
  });

  return resolveById(id);
};

const update = async (id, data, user = null) => {
  await resolveById(id);
  const now = new Date();
  const effectiveFromVal = data.effectiveFrom ?? data.effective_from;
  const effectiveUntilVal = data.effectiveUntil ?? data.effective_until;

  await prisma.workShiftPattern.update({
    where: { id: String(id) },
    data: {
      personId: Number(data.personId ?? data.person_id),
      shiftId: String(data.shiftId ?? data.shift_id),
      effectiveFrom: parseDate(effectiveFromVal) || now,
      effectiveUntil: parseDate(effectiveUntilVal),
      updatedAt: now,
      updatedBy: user?.id ?? null,
    },
  });

  return resolveById(id);
};

const remove = async (id) => {
  await resolveById(id);
  await prisma.workShiftPattern.update({
    where: { id: String(id) },
    data: { isDeleted: true, deletedAt: new Date() },
  });
};

module.exports = {
  resolveAll,
  resolveLatestPerPerson,
  getAll,
  resolveById,
  create,
  update,
  remove,
};
