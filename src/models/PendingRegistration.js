const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const PendingRegistration = sequelize.define(
  'PendingRegistration',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },

    name: {
      type: DataTypes.STRING(120),
      allowNull: false,
    },

    email: {
      type: DataTypes.STRING(254),
      allowNull: false,
    },

    passwordHash: {
      type: DataTypes.STRING,
      allowNull: false,
    },

    codeHash: {
      type: DataTypes.STRING(64),
      allowNull: false,
    },

    expiresAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },

    attempts: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },

    lastSentAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },

    sendCount: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
  },
  {
    tableName: 'pending_registrations',
    timestamps: true,

    indexes: [
      {
        fields: ['email'],
      },
      {
        fields: ['expiresAt'],
      },
    ],
  }
);

module.exports = PendingRegistration;