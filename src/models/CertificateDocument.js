const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const CertificateDocument = sequelize.define(
  'CertificateDocument',
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },

    certificateId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      unique: true,
      references: {
        model: 'certificates',
        key: 'id',
      },
      onDelete: 'CASCADE',
      onUpdate: 'CASCADE',
    },

    unsignedPdf: {
      type: DataTypes.BLOB,
      allowNull: false,
    },

    unsignedSha256: {
      type: DataTypes.STRING(64),
      allowNull: false,
    },

    signedPdf: {
      type: DataTypes.BLOB,
      allowNull: true,
    },

    signedSha256: {
      type: DataTypes.STRING(64),
      allowNull: true,
    },

    publishedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },

    publishedBy: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: 'users',
        key: 'id',
      },
      onDelete: 'SET NULL',
      onUpdate: 'CASCADE',
    },

    publishedByName: {
      type: DataTypes.STRING,
      allowNull: true,
    },

    manuallyChecked: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
  },
  {
    tableName: 'certificate_documents',
    timestamps: true,

    defaultScope: {
      attributes: {
        exclude: [
          'unsignedPdf',
          'signedPdf',
        ],
      },
    },
  }
);

module.exports = CertificateDocument;