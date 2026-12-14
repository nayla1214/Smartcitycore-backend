const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const GoogleIdentity = sequelize.define(
  'GoogleIdentity',
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },

    googleSub: {
      type: DataTypes.STRING(255),
      allowNull: false,
      unique: true,
    },

    userId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      unique: true,

      references: {
        model: 'users',
        key: 'id',
      },

      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    },
  },
  {
    tableName: 'google_identities',
    timestamps: true,
  }
);

module.exports = GoogleIdentity;