const prisma = require('../config/prisma');
const { paginate, parsePaginationParams } = require('../helpers/pagination.helper');

/**
 * Person Service (m_person / Pegawai/Karyawan)
 */

const SORT_MAP = {
  id: 'p.id',
  nip: 'p.nip',
  name: 'p.name',
  createdAt: 'p.created_at',
  created_at: 'p.created_at',
  updatedAt: 'p.updated_at',
  updated_at: 'p.updated_at',
  institutionId: 'p.institution_id',
  institution_id: 'p.institution_id',
  positionId: 'p.position_id',
  position_id: 'p.position_id',
  departmentId: 'p.department_id',
  department_id: 'p.department_id',
  institutionName: 'i.name',
  positionName: 'pos.name',
  departmentName: 'dept.name',
  latestShiftName: 'latest_ws.name',
};

const selectPersonDTOQuery = `
  SELECT 
    p.id, p.nip, p.name, p.gender, p.birth_date AS birthDate, p.tmt, 
    p.phone, p.email, p.address, p.status, p.photo,
    p.created_by AS createdBy, p.created_at AS createdAt, 
    p.updated_by AS updatedBy, p.updated_at AS updatedAt, p.deleted_at AS deletedAt, 
    p.is_deleted AS isDeleted, 
    p.institution_id AS institutionId, i.code AS institutionCode, i.name AS institutionName,
    p.position_id AS positionId, pos.code AS positionCode, pos.name AS positionName,
    p.department_id AS departmentId, dept.code AS departmentCode, dept.name AS departmentName
  FROM m_person p
  LEFT JOIN m_institution i ON p.institution_id = i.id
  LEFT JOIN m_position pos ON p.position_id = pos.id
  LEFT JOIN m_department dept ON p.department_id = dept.id
`;

const personSelect = {
  id: true,
  nip: true,
  name: true,
  gender: true,
  birthDate: true,
  tmt: true,
  phone: true,
  email: true,
  address: true,
  institutionId: true,
  positionId: true,
  departmentId: true,
  status: true,
  photo: true,
  createdAt: true,
  createdBy: true,
  updatedAt: true,
  updatedBy: true,
  deletedAt: true,
  isDeleted: true,
};

const parseBoolean = (val, defaultVal = false) => {
  if (val === null || val === undefined) return defaultVal;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (typeof val === 'string') return val === 'true' || val === '1';
  return Boolean(val);
};

const resolveAll = async (params = {}) => {
  const { pageNumber, pageSize, skip } = parsePaginationParams(params);
  const keyword = params.q ?? null;
  const institutionId = params.institutionId ?? params.institution_id ?? null;
  const positionId = params.positionId ?? params.position_id ?? null;
  const departmentId = params.departmentId ?? params.department_id ?? null;
  const status = params.status ?? null;
  const ignorePaging = parseBoolean(params.ignorePaging, false);

  const sortBy = SORT_MAP[params.sortBy] ?? 'p.created_at';
  const sortType = params.sortType ?? 'DESC';

  const conditions = ['p.is_deleted = 0'];
  const values = [];

  if (institutionId) {
    conditions.push('p.institution_id = ?');
    values.push(Number(institutionId));
  }

  if (positionId) {
    conditions.push('p.position_id = ?');
    values.push(Number(positionId));
  }

  if (departmentId) {
    conditions.push('p.department_id = ?');
    values.push(Number(departmentId));
  }

  if (status) {
    conditions.push('p.status = ?');
    values.push(status);
  }

  if (keyword) {
    conditions.push('CONCAT(COALESCE(p.nip, ""), COALESCE(p.name, ""), COALESCE(p.email, ""), COALESCE(p.phone, ""), COALESCE(i.name, ""), COALESCE(pos.name, ""), COALESCE(dept.name, "")) LIKE ?');
    values.push(`%${keyword}%`);
  }

  const whereSql = conditions.join(' AND ');

  const countSql = `SELECT COUNT(*) AS total FROM (${selectPersonDTOQuery} WHERE ${whereSql}) x`;
  const countResult = await prisma.$queryRawUnsafe(countSql, ...values);
  const total = Number(countResult[0]?.total ?? 0);

  let dataSql = `
    ${selectPersonDTOQuery}
    WHERE ${whereSql}
    ORDER BY ${sortBy} ${sortType}
  `;

  let items;
  if (ignorePaging) {
    items = await prisma.$queryRawUnsafe(dataSql, ...values);
  } else {
    dataSql += ` LIMIT ? OFFSET ?`;
    items = await prisma.$queryRawUnsafe(dataSql, ...values, pageSize, skip);
  }

  return paginate(items, total, pageNumber, ignorePaging ? (total || 1) : pageSize);
};

const resolveAllWithLatestShift = async (params = {}) => {
  const { pageNumber, pageSize, skip } = parsePaginationParams(params);
  const keyword = typeof params.q === 'string' ? params.q.trim() : (params.q ?? null);
  const institutionId = params.institutionId ?? params.institution_id ?? null;
  const positionId = params.positionId ?? params.position_id ?? null;
  const departmentId = params.departmentId ?? params.department_id ?? null;
  const status = params.status ?? null;
  const ignorePaging = parseBoolean(params.ignorePaging, false);

  const sortBy = SORT_MAP[params.sortBy] ?? 'p.created_at';
  const sortType = String(params.sortType || '').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const conditions = ['p.is_deleted = 0'];
  const values = [];

  if (institutionId) {
    conditions.push('p.institution_id = ?');
    values.push(Number(institutionId));
  }

  if (positionId) {
    conditions.push('p.position_id = ?');
    values.push(Number(positionId));
  }

  if (departmentId) {
    conditions.push('p.department_id = ?');
    values.push(Number(departmentId));
  }

  if (status) {
    conditions.push('p.status = ?');
    values.push(status);
  }

  const latestPatternJoinSql = `
    LEFT JOIN work_shift_pattern latest_wsp ON latest_wsp.id = (
      SELECT wsp2.id
      FROM work_shift_pattern wsp2
      WHERE wsp2.person_id = p.id AND wsp2.is_deleted = 0
      ORDER BY wsp2.effective_from DESC, wsp2.created_at DESC, wsp2.id DESC
      LIMIT 1
    )
    LEFT JOIN work_shift latest_ws ON latest_wsp.shift_id = latest_ws.id AND latest_ws.is_deleted = 0
  `;

  if (keyword) {
    const likePattern = `%${keyword}%`;
    conditions.push(
      '(p.nip LIKE ? OR p.name LIKE ? OR p.email LIKE ? OR p.phone LIKE ? OR i.name LIKE ? OR pos.name LIKE ? OR dept.name LIKE ? OR latest_ws.name LIKE ?)'
    );
    values.push(likePattern, likePattern, likePattern, likePattern, likePattern, likePattern, likePattern, likePattern);
  }

  const whereSql = conditions.join(' AND ');

  let countFromSql = 'FROM m_person p';
  if (keyword) {
    countFromSql += `
      LEFT JOIN m_institution i ON p.institution_id = i.id
      LEFT JOIN m_position pos ON p.position_id = pos.id
      LEFT JOIN m_department dept ON p.department_id = dept.id
      ${latestPatternJoinSql}
    `;
  }

  const countSql = `SELECT COUNT(*) AS total ${countFromSql} WHERE ${whereSql}`;

  let dataSql = `
    SELECT
      p.id, p.nip, p.name, p.gender, p.birth_date AS birthDate, p.tmt,
      p.phone, p.email, p.address, p.status, p.photo,
      p.institution_id AS institutionId, i.code AS institutionCode, i.name AS institutionName,
      p.position_id AS positionId, pos.code AS positionCode, pos.name AS positionName,
      p.department_id AS departmentId, dept.code AS departmentCode, dept.name AS departmentName,
      latest_wsp.id AS latestPatternId,
      latest_wsp.shift_id AS latestShiftId,
      latest_ws.code AS latestShiftCode,
      latest_ws.name AS latestShiftName,
      latest_wsp.effective_from AS latestEffectiveFrom
    FROM m_person p
    LEFT JOIN m_institution i ON p.institution_id = i.id
    LEFT JOIN m_position pos ON p.position_id = pos.id
    LEFT JOIN m_department dept ON p.department_id = dept.id
    ${latestPatternJoinSql}
    WHERE ${whereSql}
    ORDER BY ${sortBy} ${sortType}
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

const getAll = async (params = {}) => {
  const institutionId = params.institutionId ?? params.institution_id ?? null;
  const conditions = ['p.is_deleted = 0'];
  const values = [];

  if (institutionId) {
    conditions.push('p.institution_id = ?');
    values.push(Number(institutionId));
  }

  const whereSql = conditions.join(' AND ');
  const dataSql = `
    ${selectPersonDTOQuery}
    WHERE ${whereSql}
    ORDER BY p.name ASC
  `;

  return prisma.$queryRawUnsafe(dataSql, ...values);
};

const resolveById = async (id) => {
  const dataSql = `
    ${selectPersonDTOQuery}
    WHERE p.id = ? AND p.is_deleted = 0
  `;
  const result = await prisma.$queryRawUnsafe(dataSql, Number(id));
  if (!result || !result.length) throw { status: 404, message: 'Person/Pegawai tidak ditemukan' };
  return result[0];
};

const getById = async (id) => {
  const person = await prisma.mPerson.findFirst({
    where: { id: Number(id), isDeleted: false },
    select: personSelect,
  });
  if (!person) throw { status: 404, message: 'Person/Pegawai tidak ditemukan' };
  return person;
};

const create = async (data, user = null) => {
  return prisma.mPerson.create({
    data: {
      nip: data.nip ?? null,
      name: data.name,
      gender: data.gender ?? null,
      birthDate: data.birthDate ?? data.birth_date ? new Date(data.birthDate ?? data.birth_date) : null,
      tmt: data.tmt ? new Date(data.tmt) : null,
      phone: data.phone ?? null,
      email: data.email ?? null,
      address: data.address ?? null,
      institutionId: data.institutionId ? Number(data.institutionId) : null,
      positionId: data.positionId ?? data.position_id ? Number(data.positionId ?? data.position_id) : null,
      departmentId: data.departmentId ?? data.department_id ? Number(data.departmentId ?? data.department_id) : null,
      status: data.status ?? 'aktif',
      photo: data.photo ?? null,
      createdAt: new Date(),
      createdBy: user?.id ?? null,
    },
    select: personSelect,
  });
};

const update = async (id, data, user = null) => {
  await getById(id);
  return prisma.mPerson.update({
    where: { id: Number(id) },
    data: {
      nip: data.nip ?? null,
      name: data.name,
      gender: data.gender ?? null,
      birthDate: data.birthDate ?? data.birth_date ? new Date(data.birthDate ?? data.birth_date) : null,
      tmt: data.tmt ? new Date(data.tmt) : null,
      phone: data.phone ?? null,
      email: data.email ?? null,
      address: data.address ?? null,
      institutionId: data.institutionId ? Number(data.institutionId) : null,
      positionId: data.positionId ?? data.position_id ? Number(data.positionId ?? data.position_id) : null,
      departmentId: data.departmentId ?? data.department_id ? Number(data.departmentId ?? data.department_id) : null,
      status: data.status ?? 'aktif',
      photo: data.photo ?? null,
      updatedAt: new Date(),
      updatedBy: user?.id ?? null,
    },
    select: personSelect,
  });
};

const remove = async (id) => {
  await getById(id);
  await prisma.mPerson.update({
    where: { id: Number(id) },
    data: { isDeleted: true, deletedAt: new Date() },
  });
};

module.exports = { resolveAll, resolveAllWithLatestShift, getAll, getById, resolveById, create, update, remove };
